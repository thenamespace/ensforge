/**
 * Failures in off-chain lookups (EIP-3668 CCIP-Read): the gateway request, its answer, and the lookup itself.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/GatewayError" as const

/**
 * The gateway did not answer, or answered with an HTTP error.
 *
 * **Details**
 *
 * Code `GATEWAY_REQUEST_FAILED`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class GatewayRequestFailed extends Data.TaggedError("GatewayRequestFailed")<
  EnsforgeError.ReasonFields & { readonly url?: string | undefined; readonly status?: number | undefined }
> {
  readonly code = "GATEWAY_REQUEST_FAILED"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry later; the gateway's operator runs it."
  override get message(): string {
    return internal.withDetail(
      this.status === undefined
        ? "The off-chain gateway request failed"
        : `The off-chain gateway request failed (HTTP ${this.status})`,
      this.detail
    )
  }
}

/**
 * The answer is malformed, its signature or proof does not verify, or it is stale.
 *
 * **Details**
 *
 * Code `GATEWAY_RESPONSE_INVALID`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class GatewayResponseInvalid
  extends Data.TaggedError("GatewayResponseInvalid")<EnsforgeError.ReasonFields & { readonly url?: string | undefined }>
{
  readonly code = "GATEWAY_RESPONSE_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "The gateway or its verifier is at fault; try later, or report it to the gateway's operator."
  override get message(): string {
    return internal.withDetail("The off-chain gateway returned an answer the resolver rejects", this.detail)
  }
}

/**
 * An `OffchainLookup` names another sender than the contract called (EIP-3668).
 *
 * **Details**
 *
 * Code `OFFCHAIN_LOOKUP_INVALID`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class OffchainLookupInvalid extends Data.TaggedError("OffchainLookupInvalid")<
  EnsforgeError.ReasonFields & { readonly sender?: Address | undefined }
> {
  readonly code = "OFFCHAIN_LOOKUP_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "The resolver is broken or malicious; ensforge never follows such a lookup."
  override get message(): string {
    return internal.withDetail("The resolver requested an off-chain lookup from an unexpected sender", this.detail)
  }
}

/**
 * The reason behind a `GatewayError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason = GatewayRequestFailed | GatewayResponseInvalid | OffchainLookupInvalid

/**
 * An off-chain gateway could not answer. Some failures are worth retrying; `isRetryable` says which.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a gateway failure)
 *
 * ```ts import.meta.vitest
 * import { GatewayError } from "@ensforge/sdk"
 *
 * const error = new GatewayError.GatewayError({ reason: new GatewayError.GatewayRequestFailed({ status: 503 }) })
 *
 * error.shortMessage // => "The off-chain gateway request failed (HTTP 503)"
 * error.isRetryable // => true
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class GatewayError extends Data.TaggedError("GatewayError")<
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
    return internal.docsPath("GatewayError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("GatewayError", this.reason._tag)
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
 * Checks whether a value is a `GatewayError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isGatewayError = (u: unknown): u is GatewayError => Predicate.hasProperty(u, TypeId)
