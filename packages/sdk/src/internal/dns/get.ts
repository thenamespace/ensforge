import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, decodeFunctionResult, encodeFunctionData, isAddress, isAddressEqual, keccak256, size } from "viem"
import { packetToBytes } from "viem/ens"

import * as ChainError from "../../ChainError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as Dns from "../../Dns.ts"
import * as DnsError from "../../DnsError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { nonZero } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { load } from "../name/load.ts"
import { invalidName } from "../name/normalize.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"
import { call, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { resolve } from "../rpc/universalResolver.ts"
import { fetchTxtProof, gatewayUrlsOf } from "./gateway.ts"
import { offchainResolversOf, ownerOf } from "./txt.ts"

// A DNS name has a DNS top-level domain: `eth` and `reverse` exist only in ENS, and a label known only by its hash has
// no DNS spelling.
const dnsParts = (name: string, context: EnsforgeError.Context): Result.Result<Parts, InputError.InputError> =>
  Result.flatMap(toParts(name, context), (parts) => {
    const tld = Arr.lastNonEmpty(Str.split(".")(parts.name))
    if (tld === "eth" || tld === "reverse" || Str.includes("[")(parts.name)) {
      return Result.fail(invalidName(name, { detail: "it is not a DNS name" }, context))
    }

    return Result.succeed(parts)
  })

/**
 * What every gateway read starts with, before any request but the gateway provider's: the DNS name, the reader on the
 * ENS chain at the client's block tag, and the gateways.
 *
 * @internal
 */
export const prepare = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters,
  operation: string
) {
  const context = { operation, ensName: options.name }
  const parts = yield* Effect.fromResult(dnsParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, {}, context))
  const urls = yield* gatewayUrlsOf(reader, options.gatewayUrls)

  return { parts, reader, urls }
})

// Whether an `ENS1` record's resolver can answer: an address, or an ENS name whose ETH address is set, as the DNS TLD
// resolver requires. A name that does not resolve is skipped; RPC failures still fail.
const isUsable = (
  reader: Reader.Reader,
  { resolver }: Dns.OffchainResolver
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> => {
  if (isAddress(resolver, { strict: false })) return Effect.succeed(true)

  const parts = toParts(resolver, reader.context)
  if (Result.isFailure(parts)) return Effect.succeed(false)

  const call = encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [parts.success.node] })

  return resolve(reader, parts.success, call).pipe(
    // The DNS TLD resolver takes only a 32-byte answer.
    Effect.map(({ data }) =>
      size(data) === 32
      && nonZero(decodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", data })) !== null
    ),
    Effect.catchIf((error) => !ChainError.isChainError(error), () => Effect.succeed(false))
  )
}

/**
 * What importing a DNS name through ENSv1's DNS registrar would do now: its status, the proof a claim sends, and the
 * registrar's refusal when it would revert. A claim the checks allow is simulated, since the registrar also refuses
 * names under a TLD it does not manage, and a proof older than one it holds for any of the proof's RRSets.
 *
 * @internal
 */
export const inspect = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters,
  operation: string
): Effect.fn.Return<
  {
    readonly status: Dns.Status
    readonly proof: Dns.Proof
    readonly parts: Parts
    readonly reader: Reader.Reader
    readonly refusal: DnsError.DnsError | undefined
  },
  EnsforgeError.EnsforgeError
> {
  const v1 = ens.deployment.v1?.contracts
  if (v1 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv1's DNS registrar" }),
      operation,
      ensName: options.name,
      chainId: ens.chain.id
    })
  }

  const { parts, reader, urls } = yield* prepare(ens, options, operation)
  // DNSRegistrar imports a name only under a public suffix of its list: `com`, or `co.nz` for `example.co.nz`.
  const parent = Arr.join(Arr.drop(Str.split(".")(parts.name), 1), ".")
  const { proven, registryOwner, inception, publicSuffix } = yield* Effect.all({
    proven: fetchTxtProof(reader, `_ens.${parts.name}`, urls),
    registryOwner: readContract(reader, {
      address: v1.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "owner",
      args: [parts.node]
    }),
    inception: readContract(reader, {
      address: v1.dnsRegistrar,
      abi: Abis.v1.dnsRegistrar,
      functionName: "inceptions",
      args: [parts.node]
    }),
    publicSuffix: readContract(reader, {
      address: v1.dnsRegistrar,
      abi: Abis.v1.dnsRegistrar,
      functionName: "suffixes"
    }).pipe(Effect.flatMap((suffixes) =>
      readContract(reader, {
        address: suffixes,
        abi: Abis.v1.publicSuffixList,
        functionName: "isPublicSuffix",
        args: [parent === "" ? "0x00" : bytesToHex(packetToBytes(parent))]
      })
    ))
  }, { concurrency: "unbounded" })

  // An empty proof proves nothing, though the oracle accepts it: it ends at the trust anchors.
  const { proof } = proven
  const proofValid = proof.rrsets.length > 0 && proof.rrsets.at(-1)?.rrset !== "0x"
    && (yield* readContractOrUndefined(reader, {
        address: v1.dnssecOracle,
        abi: Abis.v1.dnssecOracle,
        functionName: "verifyRRSet",
        args: [proof.rrsets]
      })) !== undefined

  const owner = nonZero(registryOwner)
  const dnsOwner = ownerOf(proven.records)
  const checked: Dns.ImportAction = !publicSuffix
    ? "unsupported"
    : dnsOwner === null
    ? "set-txt-record"
    : !proofValid
    ? "proof-invalid"
    : owner !== null && isAddressEqual(owner, dnsOwner)
    ? "none"
    : "claim"

  // `proveAndClaim` is open to any sender, so its simulation answers for every signer.
  const refusal = checked !== "claim" ? undefined : yield* call(reader, {
    to: v1.dnsRegistrar,
    data: encodeFunctionData({
      abi: Abis.v1.dnsRegistrar,
      functionName: "proveAndClaim",
      args: [parts.dns, proof.rrsets]
    })
  }).pipe(
    Effect.as(undefined),
    Effect.catch((failure) => {
      const error = fromViem(
        failure.cause,
        { ...reader.context, contract: v1.dnsRegistrar, functionName: "proveAndClaim" },
        "registrar"
      )

      return DnsError.isDnsError(error) ? Effect.succeed(error) : Effect.fail(error)
    })
  )
  const action: Dns.ImportAction = refusal === undefined
    ? checked
    : refusal.reason._tag === "TldNotPublic" || refusal.reason._tag === "TldNotManaged"
    ? "unsupported"
    : refusal.reason._tag === "DnsRecordMissing"
    ? "set-txt-record"
    : "proof-invalid"

  return {
    status: {
      name: parts.name,
      imported: owner !== null,
      owner,
      dnsOwner,
      proofValid,
      importedInception: inception === 0 ? null : inception,
      proofInception: proof.inception,
      action
    },
    proof,
    parts,
    reader,
    refusal
  }
})

/** @internal */
export const getStatus = Effect.fn("Dns.getStatus")(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters
): Effect.fn.Return<Dns.Status, EnsforgeError.EnsforgeError> {
  return (yield* inspect(ens, options, "Dns.getStatus")).status
})

/** @internal */
export const getProof = Effect.fn("Dns.getProof")(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters
): Effect.fn.Return<Dns.Proof, EnsforgeError.EnsforgeError> {
  const { parts, reader, urls } = yield* prepare(ens, options, "Dns.getProof")
  const { proof } = yield* fetchTxtProof(reader, `_ens.${parts.name}`, urls)

  return proof
})

/** @internal */
export const getOffchainResolver = Effect.fn("Dns.getOffchainResolver")(function*(
  ens: Ensforge.Ensforge,
  options: Dns.GatewayParameters
): Effect.fn.Return<Dns.OffchainResolver | null, EnsforgeError.EnsforgeError> {
  const { parts, reader, urls } = yield* prepare(ens, options, "Dns.getOffchainResolver")
  const { records } = yield* fetchTxtProof(reader, parts.name, urls)

  // Like the DNS TLD resolver, the first record whose resolver can answer wins.
  const found = yield* Effect.findFirst(offchainResolversOf(records), (candidate) => isUsable(reader, candidate))

  return Option.getOrNull(found)
})

/** @internal */
export const getRecords = Effect.fn("Dns.getRecords")(function*(
  ens: Ensforge.Ensforge,
  options: Dns.getRecords.Parameters
): Effect.fn.Return<Dns.getRecords.Result, EnsforgeError.EnsforgeError> {
  const context = { operation: "Dns.getRecords", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const queries = options.records ?? []

  const { resolver } = (yield* load(reader, parts)).state
  if (resolver === null) {
    return {
      resolver: null,
      zonehash: null,
      records: Arr.map(queries, ({ name, type }) => ({ name, type, data: null }))
    }
  }

  // Resolvers without the DNS profiles revert, and empty bytes are no record: both read as missing.
  const { zonehash, records } = yield* Effect.all({
    zonehash: readContractOrUndefined(reader, {
      address: resolver,
      abi: Abis.shared.dnsZoneResolver,
      functionName: "zonehash",
      args: [parts.node]
    }),
    records: Effect.forEach(queries, ({ name, type }) =>
      Effect.map(
        readContractOrUndefined(reader, {
          address: resolver,
          abi: Abis.shared.dnsRecordResolver,
          functionName: "dnsRecord",
          // DNS owner names are case-insensitive; resolvers key records by the hash of the lowercase wire form.
          args: [parts.node, keccak256(bytesToHex(packetToBytes(Str.toLowerCase(name)))), type]
        }),
        (data) => ({ name, type, data: data === undefined || data === "0x" ? null : data })
      ), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })

  return { resolver, zonehash: zonehash === undefined || zonehash === "0x" ? null : zonehash, records }
})
