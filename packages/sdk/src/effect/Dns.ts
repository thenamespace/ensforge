/**
 * DNS names in ENS: their DNSSEC proofs, whether they are imported, the gasless `ENS1` records they publish, and the
 * DNS records a resolver stores.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import * as Root from "../Dns.ts"
import type * as EnsforgeError from "../EnsforgeError.ts"
import * as diagnosis from "../internal/dns/diagnose.ts"
import * as reads from "../internal/dns/get.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * One signed RRSet of a DNSSEC proof.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SignedRRSet = Root.SignedRRSet

/**
 * A DNSSEC proof of a DNS name's TXT records; see `Dns.Proof` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Proof = Root.Proof

/**
 * The next step for a DNS name to be usable in ENS; see `Dns.ImportAction` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ImportAction = Root.ImportAction

/**
 * Whether a DNS name is imported into ENS, and what it needs to be.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Status = Root.Status

/**
 * A gasless DNS name's resolver, from an `ENS1` TXT record.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type OffchainResolver = Root.OffchainResolver

/**
 * One DNS record set a resolver stores for a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RecordSet = Root.RecordSet

/**
 * What the DNSSEC reads take: the DNS name, and the gateways to fetch its proof from.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type GatewayParameters = Root.GatewayParameters

/**
 * Reads whether a DNS name is imported into ENS, and what it needs to be; see `Dns.getStatus` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (
  options: GatewayParameters
): Effect.Effect<Status, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getStatus(ens, options))

/**
 * Fetches the DNSSEC proof of a DNS name's `_ens` TXT record; see `Dns.getProof` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getProof = (options: GatewayParameters): Effect.Effect<Proof, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getProof(ens, options))

/**
 * Reads the resolver a gasless DNS name names in an `ENS1` TXT record; see `Dns.getOffchainResolver` in the Promise
 * API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getOffchainResolver = (
  options: GatewayParameters
): Effect.Effect<OffchainResolver | null, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getOffchainResolver(ens, options))

/**
 * Explains, zone by zone, whether ENS's DNSSEC oracle accepts the proof of a DNS name's `_ens` record; see
 * `Dns.diagnose` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const diagnose = (
  options: GatewayParameters
): Effect.Effect<Root.diagnose.Result, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => diagnosis.diagnose(ens, options))

/**
 * Reads the DNS records and the zonehash a name stores on its resolver; see `Dns.getRecords` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRecords = (
  options: Root.getRecords.Parameters
): Effect.Effect<Root.getRecords.Result, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getRecords(ens, options))

/**
 * Imports a DNS name into ENSv1 with a DNSSEC proof of its `_ens` TXT record; see `Dns.claim` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const claim: typeof Root.claim = Root.claim
