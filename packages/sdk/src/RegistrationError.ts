/**
 * Failures registering a name: the commit-reveal steps, the duration and the payment token.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address, Hex } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/RegistrationError" as const

/**
 * The register step came before the commitment's minimum age.
 *
 * **Details**
 *
 * Code `COMMITMENT_TOO_NEW`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CommitmentTooNew extends Data.TaggedError("CommitmentTooNew")<
  EnsforgeError.ReasonFields & { readonly commitment?: Hex | undefined; readonly readyAt?: bigint | undefined }
> {
  readonly code = "COMMITMENT_TOO_NEW"
  readonly isRetryable: boolean = true
  readonly hint: string = "Wait for the minimum commitment age, then register."
  override get message(): string {
    return internal.withDetail("The registration commitment is not ready yet", this.detail)
  }
}

/**
 * The register step came after the commitment's maximum age.
 *
 * **Details**
 *
 * Code `COMMITMENT_TOO_OLD`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CommitmentTooOld extends Data.TaggedError("CommitmentTooOld")<
  EnsforgeError.ReasonFields & { readonly commitment?: Hex | undefined; readonly expiresAt?: bigint | undefined }
> {
  readonly code = "COMMITMENT_TOO_OLD"
  readonly isRetryable: boolean = false
  readonly hint: string = "Commit again, then register."
  override get message(): string {
    return internal.withDetail("The registration commitment has expired", this.detail)
  }
}

/**
 * A commit step repeats a commitment that has not expired.
 *
 * **Details**
 *
 * Code `COMMITMENT_EXISTS`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CommitmentExists extends Data.TaggedError("CommitmentExists")<
  EnsforgeError.ReasonFields & {
    readonly commitment?: Hex | undefined
    /** When the commitment can be revealed, when known: a UI can show when to register. */
    readonly readyAt?: bigint | undefined
  }
> {
  readonly code = "COMMITMENT_EXISTS"
  readonly isRetryable: boolean = false
  readonly hint: string = "Wait for the existing commitment, or register with it."
  override get message(): string {
    return internal.withDetail("An unexpired commitment with the same data already exists", this.detail)
  }
}

/**
 * The register step has no matching commitment.
 *
 * **Details**
 *
 * Code `COMMITMENT_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CommitmentNotFound
  extends Data.TaggedError("CommitmentNotFound")<EnsforgeError.ReasonFields & { readonly commitment?: Hex | undefined }>
{
  readonly code = "COMMITMENT_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Commit first, then register."
  override get message(): string {
    return internal.withDetail("No commitment was found for this registration", this.detail)
  }
}

/**
 * The registration or renewal duration is below the registrar's minimum, or a renewal is too short to leave a name in
 * its grace period registered for a day.
 *
 * **Details**
 *
 * Code `DURATION_TOO_SHORT`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class DurationTooShort
  extends Data.TaggedError("DurationTooShort")<EnsforgeError.ReasonFields & { readonly duration?: bigint | undefined }>
{
  readonly code = "DURATION_TOO_SHORT"
  readonly isRetryable: boolean = false
  readonly hint: string = "Register for at least the registrar's minimum, 28 days on `.eth`."
  override get message(): string {
    return internal.withDetail("The duration is shorter than the registrar's minimum", this.detail)
  }
}

/**
 * The ENSv2 registrar has no price for the token.
 *
 * **Details**
 *
 * Code `PAYMENT_TOKEN_UNSUPPORTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PaymentTokenUnsupported extends Data.TaggedError("PaymentTokenUnsupported")<
  EnsforgeError.ReasonFields & { readonly token?: Address | undefined }
> {
  readonly code = "PAYMENT_TOKEN_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pay with a token the registrar lists."
  override get message(): string {
    return internal.withDetail("The registrar does not accept this payment token", this.detail)
  }
}

/**
 * The reason behind a `RegistrationError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | CommitmentTooNew
  | CommitmentTooOld
  | CommitmentExists
  | CommitmentNotFound
  | DurationTooShort
  | PaymentTokenUnsupported

/**
 * Registering the name failed. Follow the hint: some steps succeed after a wait.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Waiting for a commitment)
 *
 * ```ts import.meta.vitest
 * import { RegistrationError } from "@ensforge/sdk"
 *
 * const error = new RegistrationError.RegistrationError({ reason: new RegistrationError.CommitmentTooNew({ readyAt: 1_800_000_000n }) })
 *
 * error.isRetryable // => true
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RegistrationError extends Data.TaggedError("RegistrationError")<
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
    return internal.docsPath("RegistrationError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("RegistrationError", this.reason._tag)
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
 * Checks whether a value is a `RegistrationError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isRegistrationError = (u: unknown): u is RegistrationError => Predicate.hasProperty(u, TypeId)
