/**
 * Failures importing or proving a DNS name (DNSSEC): the TXT record, the proof and the top-level domain.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/DnsError" as const

/**
 * The domain has no `_ens` TXT record naming an owner.
 *
 * **Details**
 *
 * Code `DNS_RECORD_MISSING`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class DnsRecordMissing extends Data.TaggedError("DnsRecordMissing")<EnsforgeError.ReasonFields> {
  readonly code = "DNS_RECORD_MISSING"
  readonly isRetryable: boolean = false
  readonly hint: string = "Add a TXT record `_ens.<name>` with the value `a=<owner address>`."
  override get message(): string {
    return internal.withDetail("The `_ens` TXT record is missing", this.detail)
  }
}

/**
 * The oracle rejects the proof: no matching key, an expired signature, or the wrong record set.
 *
 * **Details**
 *
 * Code `DNSSEC_PROOF_FAILED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class DnssecProofFailed extends Data.TaggedError("DnssecProofFailed")<EnsforgeError.ReasonFields> {
  readonly code = "DNSSEC_PROOF_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check that DNSSEC is enabled for the domain and its signatures are current."
  override get message(): string {
    return internal.withDetail("The DNSSEC proof could not be built or verified", this.detail)
  }
}

/**
 * The DNS registrar already imported a proof signed later than this one.
 *
 * **Details**
 *
 * Code `PROOF_STALE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ProofStale extends Data.TaggedError("ProofStale")<EnsforgeError.ReasonFields> {
  readonly code = "PROOF_STALE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Fetch a fresh proof and retry."
  override get message(): string {
    return internal.withDetail("The DNSSEC proof is older than the one on-chain", this.detail)
  }
}

/**
 * The DNS registrar refuses the TLD.
 *
 * **Details**
 *
 * Code `TLD_NOT_PUBLIC`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class TldNotPublic extends Data.TaggedError("TldNotPublic")<EnsforgeError.ReasonFields> {
  readonly code = "TLD_NOT_PUBLIC"
  readonly isRetryable: boolean = false
  readonly hint: string = "Only public suffixes can be imported into ENS."
  override get message(): string {
    return internal.withDetail("The top-level domain is not a public suffix and cannot be imported", this.detail)
  }
}

/**
 * A domain above the name belongs to someone other than the DNS registrar: its top-level domain runs its own ENS
 * integration (`.box`, `.art`), so the registrar cannot import names under it (`PreconditionNotMet`).
 *
 * **Details**
 *
 * Code `TLD_NOT_MANAGED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class TldNotManaged extends Data.TaggedError("TldNotManaged")<EnsforgeError.ReasonFields> {
  readonly code = "TLD_NOT_MANAGED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Names under it are claimed through the top-level domain's own integration."
  override get message(): string {
    return internal.withDetail("The DNS registrar does not manage the top-level domain", this.detail)
  }
}

/**
 * The reason behind a `DnsError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason = DnsRecordMissing | DnssecProofFailed | ProofStale | TldNotPublic | TldNotManaged

/**
 * The DNS name could not be proven or imported. Fix its DNS records, or fetch a fresh proof.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a DNS failure)
 *
 * ```ts import.meta.vitest
 * import { DnsError } from "@ensforge/sdk"
 *
 * const error = new DnsError.DnsError({ reason: new DnsError.DnsRecordMissing({}) })
 *
 * error.code // => "DNS_RECORD_MISSING"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class DnsError extends Data.TaggedError("DnsError")<
  { readonly reason: Reason } & EnsforgeError.Context
> implements EnsforgeError.Fields {
  readonly [TypeId]: typeof TypeId = TypeId
  readonly [internal.TypeId]: typeof internal.TypeId = internal.TypeId

  override readonly cause: Reason = this.reason

  get code(): Reason["code"] {
    return this.reason.code
  }

  get hint(): string {
    return this.reason.hint
  }

  get isRetryable(): boolean {
    return this.reason.isRetryable
  }

  get shortMessage(): string {
    return this.reason.message
  }

  get details(): string | undefined {
    return internal.details(this.reason)
  }

  get docsPath(): string {
    return internal.docsPath("DnsError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("DnsError", this.reason._tag)
  }

  get metaMessages(): ReadonlyArray<string> {
    return internal.metaMessages(this)
  }

  get version(): string {
    return internal.version
  }

  override get message(): string {
    return internal.render(this)
  }
}

/**
 * Checks whether a value is a `DnsError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isDnsError = (u: unknown): u is DnsError => Predicate.hasProperty(u, TypeId)
