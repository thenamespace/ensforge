/**
 * The reads of DNS names imported into ENS (the sdk's `Dns` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as PromiseDns from "@ensforge/sdk/Dns"
import * as Dns from "@ensforge/sdk/effect/Dns"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"

import * as Read from "./Read.ts"

/**
 * Reads whether a DNS name is imported, and how.
 *
 * **Details**
 *
 * The `Read` of `Dns.getStatus` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Dns.getStatus"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getStatus: Read.Read<Dns.GatewayParameters, Dns.Status, EnsforgeError.EnsforgeError> = Read.make({
  key: "Dns.getStatus",
  run: Dns.getStatus
})

/**
 * Reads the DNSSEC proof of a DNS name's `TXT` record.
 *
 * **Details**
 *
 * The `Read` of `Dns.getProof` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Dns.getProof"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getProof: Read.Read<Dns.GatewayParameters, Dns.Proof, EnsforgeError.EnsforgeError> = Read.make({
  key: "Dns.getProof",
  run: Dns.getProof
})

/**
 * Reads the offchain resolver a DNS name's `TXT` record names.
 *
 * **Details**
 *
 * The `Read` of `Dns.getOffchainResolver` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Dns.getOffchainResolver"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getOffchainResolver: Read.Read<
  Dns.GatewayParameters,
  Dns.OffchainResolver | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Dns.getOffchainResolver", run: Dns.getOffchainResolver })

/**
 * Reads the DNS records of a DNS name.
 *
 * **Details**
 *
 * The `Read` of `Dns.getRecords` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Dns.getRecords"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getRecords: Read.Read<
  PromiseDns.getRecords.Parameters,
  PromiseDns.getRecords.Result,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Dns.getRecords", run: Dns.getRecords })

/**
 * Reads why a DNS name's `_ens` record does or does not verify, zone by zone.
 *
 * **Details**
 *
 * The `Read` of `Dns.diagnose` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Dns.diagnose"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const diagnose: Read.Read<Dns.GatewayParameters, PromiseDns.diagnose.Result, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Dns.diagnose", run: Dns.diagnose })
