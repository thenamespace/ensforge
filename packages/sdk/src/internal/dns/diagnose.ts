import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Hex, isAddressEqual, zeroAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Dns from "../../Dns.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import { revertOf } from "../errors/revert.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { fetchTxtProof } from "./gateway.ts"
import { prepare } from "./get.ts"
import { ownerOf } from "./txt.ts"
import { parseDnskey, parseDs, parseRecords, parseSignedSet, RecordType, type SignedSet } from "./wire.ts"

const typeNames: { readonly [type: number]: string } = {
  [RecordType.txt]: "TXT",
  [RecordType.ds]: "DS",
  [RecordType.dnskey]: "DNSKEY"
}

// RFC 3597 spells a type without a mnemonic `TYPE<n>`.
const typeName = (type: number): string => typeNames[type] ?? `TYPE${type}`

// DNS spells the root `.`; the wire parser reads it as no labels.
const zoneName = (name: string): string => name === "" ? "." : name

// What `DNSSECImpl.verifyRRSet` reverts with, as a reader can act on it.
const details: { readonly [error: string]: (args: ReadonlyArray<unknown>) => string } = {
  SignatureExpired: ([expiration]) => `the signature expired at ${String(expiration)} (Unix seconds)`,
  SignatureNotValidYet: ([inception]) => `the signature is not valid before ${String(inception)} (Unix seconds)`,
  NoMatchingProof: () => "no key or DS record before it in the proof verifies its signature",
  ProofNameMismatch: () => "it is signed by another zone than the one the proof before it covers",
  InvalidSignerName: () => "its signer is not a zone above it",
  InvalidLabelCount: () => "its signature covers fewer labels than its name, as a wildcard's does; ENS takes none",
  InvalidProofType: () => "the set before it is neither DS nor DNSKEY",
  SignatureTypeMismatch: () => "its signature covers another record type",
  InvalidClass: () => "a record is not of class IN",
  InvalidRRSet: () => "its records have different owner names"
}

const invalid = (reader: Reader, detail: string) =>
  new GatewayError.GatewayError({ reason: new GatewayError.GatewayResponseInvalid({ detail }), ...reader.context })

type DsFields = Omit<Dns.diagnose.Ds, "digestSupported">
type KeyFields = Omit<Dns.diagnose.Dnskey, "secureEntryPoint" | "algorithmSupported">

// A signed RRSet of the proof, parsed: the name its records belong to, and the DS or DNSKEY records it holds.
interface ProofSet extends SignedSet {
  readonly owner: string
  readonly ds: ReadonlyArray<DsFields>
  readonly keys: ReadonlyArray<KeyFields>
}

const parseProofSet = (rrset: Hex): Result.Result<ProofSet, GatewayError.GatewayResponseInvalid> =>
  Result.gen(function*() {
    const set = yield* parseSignedSet(rrset)
    const of = (type: number) => Arr.filter(set.records, (record) => record.type === type)

    return {
      ...set,
      owner: set.records[0]?.name ?? "",
      ds: yield* Result.all(Arr.map(of(RecordType.ds), (record) => parseDs(record.data))),
      keys: yield* Result.all(Arr.map(of(RecordType.dnskey), (record) => parseDnskey(record.data)))
    }
  })

/** @internal */
export const diagnose = Effect.fn("Dns.diagnose")(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters
): Effect.fn.Return<Dns.diagnose.Result, EnsforgeError.EnsforgeError> {
  const oracle = ens.deployment.v1?.contracts.dnssecOracle
  if (oracle === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv1's DNSSEC oracle" }),
      operation: "Dns.diagnose",
      ensName: options.name,
      chainId: ens.chain.id
    })
  }

  const { parts, reader, urls } = yield* prepare(ens, options, "Dns.diagnose")
  const recordName = `_ens.${parts.name}`
  const { proof, records } = yield* fetchTxtProof(reader, recordName, urls)
  const signed = Arr.filter(proof.rrsets, ({ rrset }) => rrset !== "0x")
  const sets = yield* Effect.mapError(
    Effect.fromResult(Result.all(Arr.map(signed, ({ rrset }) => parseProofSet(rrset)))),
    (error) => invalid(reader, error.detail ?? "malformed DNS wire data")
  )

  // `verifyRRSet` checks each set against the one before it, so the first prefix that reverts names the set it refuses.
  const { anchors, outcomes } = yield* Effect.all({
    anchors: readContract(reader, { address: oracle, abi: Abis.v1.dnssecOracle, functionName: "anchors" }),
    outcomes: Effect.forEach(signed, (_, index) =>
      readContract(reader, {
        address: oracle,
        abi: Abis.v1.dnssecOracle,
        functionName: "verifyRRSet",
        args: [Arr.take(signed, index + 1)]
      }).pipe(
        Effect.as(undefined),
        Effect.catch((error) => {
          const revert = revertOf(error)

          return revert === undefined ? Effect.fail(error) : Effect.succeed(revert)
        })
      ), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })
  const failedAt = outcomes.findIndex((outcome) => outcome !== undefined)

  const anchorDs = yield* Effect.mapError(
    Effect.fromResult(
      Result.flatMap(parseRecords(anchors), (records) =>
        Result.all(
          Arr.map(Arr.filter(records, (record) => record.type === RecordType.ds), (record) => parseDs(record.data))
        ))
    ),
    () => invalid(reader, "the DNSSEC oracle's trust anchors are malformed")
  )

  const algorithmIds = Arr.dedupe([
    ...Arr.map(sets, (set) => set.algorithm),
    ...Arr.flatMap(sets, (set) => Arr.map(set.keys, (key) => key.algorithm))
  ])
  const digestIds = Arr.dedupe(Arr.map([...anchorDs, ...Arr.flatMap(sets, (set) => set.ds)], (ds) => ds.digestType))
  // The oracle verifies with the contract it maps each algorithm and digest type to; none means it cannot.
  const supportedOf = (functionName: "algorithms" | "digests", ids: ReadonlyArray<number>) =>
    Effect.map(
      Effect.forEach(
        ids,
        (id) => readContract(reader, { address: oracle, abi: Abis.v1.dnssecOracle, functionName, args: [id] }),
        { concurrency: "unbounded" }
      ),
      (verifiers) => new Set(Arr.filter(ids, (_, index) => !isAddressEqual(verifiers[index]!, zeroAddress)))
    )
  const supported = yield* Effect.all({
    algorithms: supportedOf("algorithms", algorithmIds),
    digests: supportedOf("digests", digestIds)
  }, { concurrency: "unbounded" })
  const algorithmSupported = (id: number) => supported.algorithms.has(id)
  const digestSupported = (id: number) => supported.digests.has(id)

  const verified = (index: number): boolean | null =>
    failedAt === -1 || index < failedAt ? true : index === failedAt ? false : null
  const signature = (set: ProofSet): Dns.diagnose.Signature => ({
    type: typeName(set.typeCovered),
    signer: zoneName(set.signer),
    keyTag: set.keyTag,
    algorithm: set.algorithm,
    algorithmSupported: algorithmSupported(set.algorithm),
    inception: set.inception,
    expiration: set.expiration
  })
  const toDs = (ds: DsFields): Dns.diagnose.Ds => ({
    ...ds,
    digestSupported: digestSupported(ds.digestType)
  })

  // Zones in proof order, root first: each zone's DS set (signed by its parent) and DNSKEY set (signed by itself).
  const zoneSets = Arr.filter(
    Arr.map(sets, (set, index) => ({ set, index })),
    ({ set }) => set.typeCovered === RecordType.ds || set.typeCovered === RecordType.dnskey
  )
  const zones = Arr.map(Arr.dedupe(Arr.map(zoneSets, ({ set }) => set.owner)), (owner): Dns.diagnose.Zone => {
    const own = Arr.filter(zoneSets, ({ set }) => set.owner === owner)
    const dsSet = own.find(({ set }) => set.typeCovered === RecordType.ds)
    const keySet = own.find(({ set }) => set.typeCovered === RecordType.dnskey)
    const outcomes = Arr.map(own, ({ index }) => verified(index))

    return {
      zone: zoneName(owner),
      ds: Arr.map(owner === "" ? anchorDs : dsSet?.set.ds ?? [], toDs),
      dnskeys: Arr.map(keySet?.set.keys ?? [], (key) => ({
        ...key,
        secureEntryPoint: (key.flags & 1) === 1,
        algorithmSupported: algorithmSupported(key.algorithm)
      })),
      signatures: Arr.map(own, ({ set }) => signature(set)),
      verified: outcomes.includes(false) ? false : outcomes.includes(null) ? null : true
    }
  })

  const recordIndex = sets.findIndex((set) => set.owner === recordName && set.typeCovered === RecordType.txt)
  const record: Dns.diagnose.OwnerRecord = {
    name: recordName,
    txt: proof.txt,
    dnsOwner: ownerOf(records),
    signature: recordIndex === -1 ? null : signature(sets[recordIndex]!),
    verified: recordIndex === -1 ? null : verified(recordIndex)
  }

  const failed = failedAt === -1 ? undefined : sets[failedAt]
  const revert = outcomes[failedAt]
  // The DS records that vouch for a refused DNSKEY set's zone: the oracle's anchors for the root.
  const vouching: ReadonlyArray<DsFields> = failed === undefined
    ? []
    : failed.owner === ""
    ? anchorDs
    : sets.filter((set) => set.owner === failed.owner).flatMap((set) => set.ds)
  const problem: Dns.diagnose.Problem | null = failed === undefined || revert === undefined ? null : {
    zone: zoneName(failed.owner),
    type: typeName(failed.typeCovered),
    error: revert.errorName ?? "unknown",
    detail: !algorithmSupported(failed.algorithm)
      ? `the oracle cannot verify algorithm ${failed.algorithm}, which signs it`
      : failed.typeCovered === RecordType.dnskey && !vouching.some((ds) => ds.keyTag === failed.keyTag)
      ? `no ${
        failed.owner === "" ? "trust anchor of the oracle" : "DS record"
      } names key ${failed.keyTag}, which signs it`
      : details[revert.errorName ?? ""]?.(revert.args ?? [])
        ?? `the oracle refuses it (${revert.errorName ?? "unknown error"})`
  }

  return {
    name: parts.name,
    oracle,
    zones,
    record,
    verdict: problem !== null ? "proof-invalid" : record.dnsOwner === null ? "record-missing" : "valid",
    problem
  }
})
