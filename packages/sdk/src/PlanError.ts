/**
 * Failures handling a write plan: prepared for another chain or account, out of date, malformed, or not found.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/PlanError" as const

/**
 * State the plan depends on changed since it was prepared.
 *
 * **Details**
 *
 * Code `PLAN_STALE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanStale extends Data.TaggedError("PlanStale")<EnsforgeError.ReasonFields> {
  readonly code = "PLAN_STALE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Prepare the plan again."
  override get message(): string {
    return internal.withDetail("The plan no longer matches on-chain state", this.detail)
  }
}

/**
 * The plan was prepared for another chain.
 *
 * **Details**
 *
 * Code `PLAN_CHAIN_MISMATCH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanChainMismatch extends Data.TaggedError("PlanChainMismatch")<
  EnsforgeError.ReasonFields & { readonly expectedChainId: number; readonly actualChainId: number }
> {
  readonly code = "PLAN_CHAIN_MISMATCH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Send it with a client on the plan's chain."
  override get message(): string {
    return internal.withDetail(`The plan is for chain ${this.expectedChainId}, not ${this.actualChainId}`, this.detail)
  }
}

/**
 * The sending account differs from the plan's.
 *
 * **Details**
 *
 * Code `PLAN_ACCOUNT_MISMATCH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanAccountMismatch extends Data.TaggedError("PlanAccountMismatch")<
  EnsforgeError.ReasonFields & { readonly expected?: Address | undefined; readonly actual?: Address | undefined }
> {
  readonly code = "PLAN_ACCOUNT_MISMATCH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Send it from the account it was prepared for, or prepare it again."
  override get message(): string {
    return internal.withDetail("The plan was prepared for another account", this.detail)
  }
}

/**
 * Decoding a plan or its progress failed.
 *
 * **Details**
 *
 * Code `PLAN_INVALID`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanInvalid extends Data.TaggedError("PlanInvalid")<EnsforgeError.ReasonFields> {
  readonly code = "PLAN_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass text `Plan.toJson` wrote."
  override get message(): string {
    return internal.withDetail("The value is not a serialized ensforge plan", this.detail)
  }
}

/**
 * A step was submitted through `via`, and the resume has none.
 *
 * **Details**
 *
 * Code `PLAN_ROUTE_REQUIRED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanRouteRequired extends Data.TaggedError("PlanRouteRequired")<EnsforgeError.ReasonFields> {
  readonly code = "PLAN_ROUTE_REQUIRED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Resume with the same `via` the plan was sent with."
  override get message(): string {
    return internal.withDetail("Part of this plan was sent through a route, which resuming needs again", this.detail)
  }
}

/**
 * A custom route (`Write.via`) failed with an error that is not an ensforge error.
 *
 * **Details**
 *
 * Code `ROUTE_FAILED`. Whether retrying helps depends on the route; `cause` keeps what it failed with.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RouteFailed
  extends Data.TaggedError("RouteFailed")<EnsforgeError.ReasonFields & { readonly via: string }>
{
  readonly code = "ROUTE_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read `cause` for the route's own error."
  override get message(): string {
    return internal.withDetail(`The ${JSON.stringify(this.via)} route failed`, this.detail)
  }
}

/**
 * No saved progress has the id.
 *
 * **Details**
 *
 * Code `PLAN_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanNotFound
  extends Data.TaggedError("PlanNotFound")<EnsforgeError.ReasonFields & { readonly id: string }>
{
  readonly code = "PLAN_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the id, and that the client uses the storage the plan was saved in."
  override get message(): string {
    return internal.withDetail(`No saved plan has the id ${JSON.stringify(this.id)}`, this.detail)
  }
}

/**
 * A check after sending found state the plan did not produce.
 *
 * **Details**
 *
 * Code `VERIFICATION_FAILED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class VerificationFailed extends Data.TaggedError("VerificationFailed")<EnsforgeError.ReasonFields> {
  readonly code = "VERIFICATION_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the name's state and compare it with the plan's steps."
  override get message(): string {
    return internal.withDetail("The plan was sent, but the result differs from the plan", this.detail)
  }
}

/**
 * The reason behind a `PlanError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | PlanStale
  | PlanChainMismatch
  | PlanAccountMismatch
  | PlanInvalid
  | PlanRouteRequired
  | RouteFailed
  | PlanNotFound
  | VerificationFailed

/**
 * The plan cannot be sent as it is. Prepare it again, or send it with the chain, account and route it was prepared for.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a plan failure)
 *
 * ```ts import.meta.vitest
 * import { PlanError } from "@ensforge/sdk"
 *
 * const error = new PlanError.PlanError({ reason: new PlanError.PlanNotFound({ id: "p1" }) })
 *
 * error.shortMessage // => "No saved plan has the id \"p1\""
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PlanError extends Data.TaggedError("PlanError")<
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
    return internal.docsPath("PlanError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("PlanError", this.reason._tag)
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
 * Checks whether a value is a `PlanError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isPlanError = (u: unknown): u is PlanError => Predicate.hasProperty(u, TypeId)
