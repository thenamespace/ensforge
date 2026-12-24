/**
 * DNS names in ENS: their DNSSEC proofs, whether they are imported, the gasless `ENS1` records they publish, and the
 * DNS records a resolver stores.
 *
 * **Gotchas**
 *
 * - DNSSEC proofs come from ENSIP-17 gateways. Only `Dns.getStatus` and `Dns.claim` verify them on-chain.
 * - Since the root zone's key rollover (October 2026), the root signs with a key Sepolia's DNSSEC oracle does not
 *   anchor, so no proof verifies there until ENS adds it: `Dns.getStatus` reports `action: "proof-invalid"`. Mainnet's
 *   oracle anchors both keys.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as DnsError from "./DnsError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as GatewayError from "./GatewayError.ts"
import type * as InputError from "./InputError.ts"
import * as diagnosis from "./internal/dns/diagnose.ts"
import * as reads from "./internal/dns/get.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * One signed RRSet of a DNSSEC proof, as DNSSEC gateways return it and `DNSRegistrar` takes it: the RRSIG data
 * followed by the records it signs, and the signature.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignedRRSet {
  readonly rrset: Hex
  readonly sig: Hex
}

/**
 * A DNSSEC proof of a DNS name's TXT records, from the root zone's keys down to the records.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Proof {
  /** The DNS name the proof is for, such as `_ens.example.com`. */
  readonly name: string
  /** The signed RRSets, root first. */
  readonly rrsets: ReadonlyArray<SignedRRSet>
  /** When the proven records were signed, in Unix seconds; `0` when they do not exist. */
  readonly inception: number
  /** When their signature expires, in Unix seconds; `0` when they do not exist. */
  readonly expiration: number
  /** The TXT records, each joined from the character-strings DNS splits it into; empty when there are none. */
  readonly txt: ReadonlyArray<string>
}

/**
 * The next step for a DNS name to be usable in ENS.
 *
 * **Details**
 *
 * - `none`: it is imported and owned by the address in its `_ens` TXT record.
 * - `claim`: import it, or import it again to move it to the address in its TXT record.
 * - `set-txt-record`: add a TXT record `_ens.<name>` with the value `a=<address>` to the DNS zone.
 * - `proof-invalid`: the TXT record exists, but its DNSSEC proof does not verify on-chain, or was signed before the
 *   one the DNS registrar holds for one of its record sets, which the registrar refuses.
 * - `unsupported`: the DNS registrar imports no names under the name's parent: it is not on its public suffix list
 *   (such as a TLD ENS does not support), or a domain above the name runs its own ENS integration (`.box`).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ImportAction = "none" | "claim" | "set-txt-record" | "proof-invalid" | "unsupported"

/**
 * Whether a DNS name is imported into ENS, and what it needs to be.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Status {
  /** The normalized name. */
  readonly name: string
  /** Whether the name has an owner in the ENSv1 registry. */
  readonly imported: boolean
  /** The name's ENSv1 registry owner, or `null` when it is not imported. */
  readonly owner: Address | null
  /** The address in the `_ens` TXT record (`a=0x…`), or `null` when there is none. */
  readonly dnsOwner: Address | null
  /** Whether the proof of the `_ens` TXT record verifies against the deployment's DNSSEC oracle. */
  readonly proofValid: boolean
  /** When the proof last imported was signed, in Unix seconds, or `null` when none was imported. */
  readonly importedInception: number | null
  /** When the current proof was signed, in Unix seconds; `0` when the TXT record does not exist. */
  readonly proofInception: number
  readonly action: ImportAction
}

/**
 * A gasless DNS name's resolver, from an `ENS1 <resolver> [context]` TXT record on the name itself (ENSIP-17).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface OffchainResolver {
  /** The resolver: a checksummed address, or an ENS name whose ETH address is the resolver. */
  readonly resolver: string
  /** The text after the resolver, which the resolver reads its records from, or `null`. */
  readonly context: string | null
}

/**
 * One DNS record set a resolver stores for a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RecordSet {
  /** The DNS owner name, as queried. */
  readonly name: string
  /** The DNS record type: `1` for A, `16` for TXT, and so on. */
  readonly type: number
  /** The records in DNS wire format (RFC 1035), or `null` when the resolver has none. */
  readonly data: Hex | null
}

/**
 * What the DNSSEC reads take: the DNS name, and the gateways to fetch its proof from.
 *
 * **Details**
 *
 * The proof is fetched now and verified at the latest block: these reads take no block.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface GatewayParameters {
  /** The DNS name, such as `example.com`. Normalized automatically. */
  readonly name: string
  /** The DNSSEC gateways (ENSIP-17), tried in order, instead of those the deployment lists. */
  readonly gatewayUrls?: ReadonlyArray<string> | undefined
}

/**
 * Options of the DNSSEC reads in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface GatewayOptions extends GatewayParameters {
  /** Aborts the read: it rejects with `signal.reason` and stops its requests. */
  readonly signal?: AbortSignal | undefined
}

/**
 * Reads whether a DNS name is imported into ENS, and what it needs to be.
 *
 * **Details**
 *
 * - It compares the name's ENSv1 registry owner with the address in its `_ens` TXT record, and verifies the record's
 *   DNSSEC proof against the deployment's DNSSEC oracle. `action` is the next step.
 * - A proof that does not verify, or is older than one the DNS registrar holds, is `action: "proof-invalid"`, not an
 *   error. A name whose parent is not on the DNS registrar's public suffix list, or under a TLD with its own ENS
 *   integration, is `action: "unsupported"`. A claim these checks allow is simulated, so `"claim"` means it would
 *   succeed now.
 * - Gasless DNS names (`ENS1` TXT records) resolve without importing; see `Dns.getOffchainResolver`.
 * - Fails with `InputError` (`InvalidName`) for a name outside DNS, such as a `.eth` name, and with `ConfigError`
 *   (`UnsupportedOnDeployment`) without a DNSSEC gateway, before any request. Fails with `GatewayError` when no
 *   gateway answers.
 *
 * **Example** (Checking a DNS name)
 *
 * ```ts
 * import { Dns, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const status = await Dns.getStatus(ens, { name: "example.com" })
 * if (status.action === "set-txt-record") console.log("Add a TXT record _ens.example.com")
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (ens: Ensforge.Ensforge, options: GatewayOptions): Promise<Status> =>
  run(reads.getStatus(ens, options), options)

/**
 * Types of `Dns.claim`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace claim {
  /**
   * The DNS name to import, and what it is imported with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends GatewayParameters {
    /**
     * The resolver the name gets, or `null` for none. Only the DNS owner may set one.
     *
     * @default when the sender is the DNS owner, the resolver the name it already owns has, else the deployment's ENSv1
     * PublicResolver; otherwise none
     */
    readonly resolver?: string | null | undefined
    /** The ETH address the name resolves to, written on its resolver after the claim. Only the DNS owner may set one. */
    readonly address?: string | undefined
  }

  /**
   * The failures of `Dns.claim`'s plan and its known reverts.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | DnsError.DnsError
    | InputError.InputError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
    | GatewayError.GatewayError
    | WalletError.WalletError
}

/**
 * Imports a DNS name into ENSv1 with a DNSSEC proof of its `_ens` TXT record, which names its owner.
 *
 * **Details**
 *
 * - Making the write sends nothing: send it with `Write.send`, alone or with other writes.
 * - The DNS registrar gives the name to the address in the TXT record, whoever sends the claim, so anyone may import
 *   a name, or import it again to follow a changed record.
 * - Sent by the DNS owner, the name also gets a resolver (the ENSv1 PublicResolver unless `resolver` says otherwise)
 *   and, with `address`, its ETH address. Claiming a name it already owns again keeps the name's resolver.
 * - Before planning it checks the name as `Dns.getStatus` does, and fails with `DnsError`: `DnsRecordMissing` without
 *   the TXT record, `DnssecProofFailed` or `ProofStale` for a proof the registrar refuses, `TldNotPublic` or
 *   `TldNotManaged` for a name it cannot import. A `resolver` or `address` from another sender than the DNS owner fails
 *   with `AuthorizationError` (`NotApproved`).
 *
 * **Example** (Importing a DNS name)
 *
 * ```ts import.meta.vitest
 * import { Dns, Write } from "@ensforge/sdk"
 *
 * const write = Dns.claim({ name: "example.com", address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
 *
 * write.operation // => "Dns.claim"
 * Write.isWrite(write) // => true
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const claim = (options: claim.Options): Write.Write<void, claim.ErrorType> =>
  writes.lazy(
    "Dns.claim",
    options,
    () => import("./internal/dns/claim.ts").then((planner) => planner.claim(options))
  ) as Write.Write<void, claim.ErrorType>

/**
 * Fetches the DNSSEC proof of a DNS name's `_ens` TXT record.
 *
 * **Details**
 *
 * - The proof comes from the deployment's DNSSEC gateways (ENSIP-17), or from `gatewayUrls`.
 * - It is not verified; `Dns.getStatus` verifies it on-chain.
 * - A name without the record gets a proof with no TXT records and `inception: 0`.
 * - Fails as `Dns.getStatus` does.
 *
 * **Example** (Fetching a proof)
 *
 * ```ts
 * import { Dns, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const proof = await Dns.getProof(ens, { name: "example.com" })
 * console.log(proof.txt)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getProof = (ens: Ensforge.Ensforge, options: GatewayOptions): Promise<Proof> =>
  run(reads.getProof(ens, options), options)

/**
 * Reads the resolver a gasless DNS name names in an `ENS1` TXT record on the name itself (ENSIP-17).
 *
 * **Details**
 *
 * - Like the DNS TLD resolver, the first `ENS1` record whose resolver can answer wins: an address, or an ENS name
 *   whose ETH address is set. Others are skipped.
 * - It returns `null` when no record names a usable resolver.
 * - The TXT records are fetched from the DNSSEC gateways and not verified.
 * - Fails as `Dns.getStatus` does.
 *
 * **Example** (Finding a gasless DNS name's resolver)
 *
 * ```ts
 * import { Dns, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const offchain = await Dns.getOffchainResolver(ens, { name: "example.com" })
 * console.log(offchain?.resolver, offchain?.context)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getOffchainResolver = (
  ens: Ensforge.Ensforge,
  options: GatewayOptions
): Promise<OffchainResolver | null> => run(reads.getOffchainResolver(ens, options), options)

/**
 * Types of `Dns.diagnose`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace diagnose {
  /**
   * Why a DNS name's `_ens` record does or does not prove its owner: each zone of its DNSSEC proof, the record, and
   * the first set the DNSSEC oracle refuses.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Result {
    /** The normalized name. */
    readonly name: string
    /** The DNSSEC oracle the proof was checked against: ENSv1's `DNSSECImpl`, which the DNS registrar trusts. */
    readonly oracle: Address
    /** Each zone of the proof, root first, down to the zone that signs the record. */
    readonly zones: ReadonlyArray<Zone>
    readonly record: OwnerRecord
    /**
     * - `valid`: the oracle verifies the whole proof, and the record names an owner.
     * - `proof-invalid`: the oracle refuses a set of the proof; `problem` says which and why.
     * - `record-missing`: the proof verifies, but there is no `_ens` TXT record with `a=<address>`.
     */
    readonly verdict: "valid" | "proof-invalid" | "record-missing"
    /** The first set of the proof the oracle refuses, or `null` when it refuses none. */
    readonly problem: Problem | null
  }

  /**
   * One zone of a DNSSEC proof: the DS records its parent publishes for it and its own DNSKEYs.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Zone {
    /** The zone, such as `com`; `.` for the root. */
    readonly zone: string
    /** Its DS records in its parent zone. The root's are the trust anchors the oracle holds. */
    readonly ds: ReadonlyArray<Ds>
    readonly dnskeys: ReadonlyArray<Dnskey>
    /** The signatures over its DS set (made by the parent) and its DNSKEY set (made by itself), in proof order. */
    readonly signatures: ReadonlyArray<Signature>
    /** Whether the oracle verifies its sets: `false` for the zone it refuses, `null` for zones after that one. */
    readonly verified: boolean | null
  }

  /**
   * A DS record: the DNSKEY of the child zone it vouches for, by key tag and algorithm, and how it hashes it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Ds {
    readonly keyTag: number
    readonly algorithm: number
    /** The digest type: `2` for SHA-256. */
    readonly digestType: number
    /** Whether the oracle has a verifier for `digestType`. */
    readonly digestSupported: boolean
  }

  /**
   * A DNSKEY record.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Dnskey {
    readonly keyTag: number
    readonly flags: number
    /** The signing algorithm: `8` for RSA/SHA-256, `13` for ECDSA P-256. */
    readonly algorithm: number
    /** Whether it is a key-signing key (flag SEP), the key a DS record usually names. */
    readonly secureEntryPoint: boolean
    /** Whether the oracle has a verifier for `algorithm`. */
    readonly algorithmSupported: boolean
  }

  /**
   * The RRSIG over one set of the proof.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Signature {
    /** The type of the records it signs: `DS`, `DNSKEY` or `TXT`. */
    readonly type: string
    /** The zone that signed it; `.` for the root. */
    readonly signer: string
    /** The key tag of the DNSKEY that signed it. */
    readonly keyTag: number
    readonly algorithm: number
    /** Whether the oracle has a verifier for `algorithm`. */
    readonly algorithmSupported: boolean
    /** When it becomes valid, in Unix seconds. */
    readonly inception: number
    /** When it expires, in Unix seconds. */
    readonly expiration: number
  }

  /**
   * The `_ens` TXT record that names a DNS name's owner for the DNS registrar.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface OwnerRecord {
    /** `_ens.<name>`. */
    readonly name: string
    /** Its TXT records; empty when it does not exist. */
    readonly txt: ReadonlyArray<string>
    /** The address its first `a=<address>` names, or `null`. */
    readonly dnsOwner: Address | null
    /** Its signature, or `null` when it does not exist. */
    readonly signature: Signature | null
    /** Whether the oracle verifies it: `null` when it does not exist or a zone above it fails. */
    readonly verified: boolean | null
  }

  /**
   * The set of a proof the oracle refuses, and why.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Problem {
    /** The name of the refused set, such as `com` or `_ens.example.com`; `.` for the root. */
    readonly zone: string
    /** The type of its records: `DS`, `DNSKEY` or `TXT`. */
    readonly type: string
    /** The oracle's error, such as `NoMatchingProof` or `SignatureExpired`. */
    readonly error: string
    /** What it means, in words. */
    readonly detail: string
  }
}

/**
 * Explains, zone by zone, whether ENS's DNSSEC oracle accepts the proof of a DNS name's `_ens` record, and which set
 * it refuses: what to show when an import fails.
 *
 * **Details**
 *
 * - It fetches the proof from the DNSSEC gateways (ENSIP-17), as `Dns.claim` does, and asks the oracle to verify each
 *   prefix of it: the first prefix it refuses names the refused set, with the oracle's error.
 * - Each zone lists its DS records (for the root, the oracle's trust anchors), its DNSKEYs and the signatures over
 *   them, each with whether the oracle supports its algorithm or digest type. A root signed by a key no anchor names,
 *   as on Sepolia after the root's key rollover, shows as a root DNSKEY set the oracle refuses.
 * - Nothing is written. It checks DNSSEC only: `Dns.getStatus` says whether the name is imported and what to do next.
 * - Fails as `Dns.getStatus` does. A proof whose records do not parse fails with `GatewayError`
 *   (`GatewayResponseInvalid`).
 *
 * **Example** (Explaining a failed import)
 *
 * ```ts
 * import { Dns, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const report = await Dns.diagnose(ens, { name: "example.com" })
 * if (report.problem !== null) console.log(`${report.problem.zone} ${report.problem.type}: ${report.problem.detail}`)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const diagnose = (ens: Ensforge.Ensforge, options: GatewayOptions): Promise<diagnose.Result> =>
  run(diagnosis.diagnose(ens, options), options)

/**
 * Types of `Dns.getRecords`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRecords {
  /**
   * What `Dns.getRecords` reads: the name, the record sets, and the block to read them at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    /** The ENS name whose resolver holds the records. Normalized automatically. */
    readonly name: string
    /** The record sets to read, by DNS owner name and record type. */
    readonly records?: ReadonlyArray<{ readonly name: string; readonly type: number }> | undefined
  }

  /**
   * Options for `Dns.getRecords`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }

  /**
   * The name's resolver, its zonehash, and each record set queried.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Result {
    /** The resolver set on the name, or `null` when it has none. */
    readonly resolver: Address | null
    /** The zonehash (EIP-1185), or `null` when it is not set. */
    readonly zonehash: Hex | null
    /** The record sets, in the order queried. */
    readonly records: ReadonlyArray<RecordSet>
  }
}

/**
 * Reads the DNS records and the zonehash a name stores on its resolver.
 *
 * **Details**
 *
 * - It reads any ENS name, not only DNS names, from the resolver set on the name itself.
 * - Each query reads one record set by DNS owner name and type, in DNS wire format. Owner names are matched in
 *   lowercase, as DNS compares them.
 * - Missing records, and resolvers without the DNS profiles, read as `null`.
 *
 * **Example** (Reading a TXT record set)
 *
 * ```ts
 * import { Dns, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const dns = await Dns.getRecords(ens, { name: "nick.eth", records: [{ name: "nick.eth", type: 16 }] })
 * console.log(dns.records[0]?.data)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRecords = (ens: Ensforge.Ensforge, options: getRecords.Options): Promise<getRecords.Result> =>
  run(reads.getRecords(ens, options), options)
