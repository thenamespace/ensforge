/**
 * Failures reading or writing through a name's resolver: no resolver, a missing record, an unsupported record type, or records kept elsewhere.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address, Hex } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/ResolverError" as const

/**
 * The name, or the name a lookup reached, has no resolver.
 *
 * **Details**
 *
 * Code `RESOLVER_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ResolverNotFound
  extends Data.TaggedError("ResolverNotFound")<EnsforgeError.ReasonFields & { readonly ensName?: string | undefined }>
{
  readonly code = "RESOLVER_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Set a resolver for the name."
  override get message(): string {
    return internal.withDetail(
      this.ensName === undefined ? "The name has no resolver" : `${this.ensName} has no resolver`,
      this.detail
    )
  }
}

/**
 * The name's resolver address has no code.
 *
 * **Details**
 *
 * Code `RESOLVER_NOT_DEPLOYED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ResolverNotDeployed extends Data.TaggedError("ResolverNotDeployed")<
  EnsforgeError.ReasonFields & {
    readonly resolver: Address
    /** The name whose resolver it is, when the revert names it: a primary name's forward check reads another name. */
    readonly ensName?: string | undefined
  }
> {
  readonly code = "RESOLVER_NOT_DEPLOYED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Deploy the resolver first, or set another one."
  override get message(): string {
    return internal.withDetail(`No contract is deployed at the resolver address ${this.resolver}`, this.detail)
  }
}

/**
 * The record the call needs is not set.
 *
 * **Details**
 *
 * Code `RECORD_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RecordNotFound
  extends Data.TaggedError("RecordNotFound")<EnsforgeError.ReasonFields & { readonly record?: string | undefined }>
{
  readonly code = "RECORD_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Set the record first."
  override get message(): string {
    return internal.withDetail(
      this.record === undefined ? "The record is not set" : `The record ${this.record} is not set`,
      this.detail
    )
  }
}

/**
 * A record holds a value that does not decode: one its schema rejects (`Records.getTyped`, `Records.decodeTyped`),
 * or, with `strict`, an avatar or header that resolves to no image (`Records.getAvatar`, `Records.getHeader`).
 *
 * **Details**
 *
 * Code `RECORD_INVALID`. Retrying fails the same way. `record` names the record, such as `text com.example` or
 * `avatar`. For a schema, `cause` is the `SchemaError`.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RecordInvalid
  extends Data.TaggedError("RecordInvalid")<EnsforgeError.ReasonFields & { readonly record: string }>
{
  readonly code = "RECORD_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "Write the record again with a value that decodes, or widen the schema."
  override get message(): string {
    return internal.withDetail(`The record ${this.record} does not decode`, this.detail)
  }
}

/**
 * The address's reverse record is empty.
 *
 * **Details**
 *
 * Code `PRIMARY_NAME_NOT_SET`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PrimaryNameNotSet
  extends Data.TaggedError("PrimaryNameNotSet")<EnsforgeError.ReasonFields & { readonly address?: Address | undefined }>
{
  readonly code = "PRIMARY_NAME_NOT_SET"
  readonly isRetryable: boolean = false
  readonly hint: string = "Set a primary name for the address."
  override get message(): string {
    return internal.withDetail("The address has no primary name", this.detail)
  }
}

/**
 * The reverse record names a name whose address record differs (ENSIP-19's forward check).
 *
 * **Details**
 *
 * Code `PRIMARY_NAME_MISMATCH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class PrimaryNameMismatch extends Data.TaggedError("PrimaryNameMismatch")<EnsforgeError.ReasonFields> {
  readonly code = "PRIMARY_NAME_MISMATCH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Set the name's address record to this address, or set another primary name."
  override get message(): string {
    return internal.withDetail("The primary name does not resolve back to this address", this.detail)
  }
}

/**
 * The resolver does not implement the record type or call; old resolvers lack newer profiles.
 *
 * **Details**
 *
 * Code `RESOLVER_PROFILE_UNSUPPORTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ResolverProfileUnsupported extends Data.TaggedError("ResolverProfileUnsupported")<
  EnsforgeError.ReasonFields & { readonly selector?: Hex | undefined }
> {
  readonly code = "RESOLVER_PROFILE_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Point the name at a resolver that supports it, such as the public resolver."
  override get message(): string {
    return internal.withDetail("The resolver does not support this record type", this.detail)
  }
}

/**
 * The resolver sends writes to another chain or a gateway (ERC-5559, ERC-7884).
 *
 * **Details**
 *
 * Code `RESOLVER_OFFCHAIN`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ResolverOffchain extends Data.TaggedError("ResolverOffchain")<
  EnsforgeError.ReasonFields & {
    readonly storage: "chain" | "gateway"
    readonly chainId?: bigint | undefined
    readonly contract?: Address | undefined
    readonly url?: string | undefined
  }
> {
  readonly code = "RESOLVER_OFFCHAIN"
  readonly isRetryable: boolean = false
  readonly hint: string = "Update the records where the resolver keeps them, or point the name at an on-chain resolver."
  override get message(): string {
    return internal.withDetail("The resolver keeps its records elsewhere; it does not accept this write", this.detail)
  }
}

/**
 * The gateway of an ERC-7884 resolver refused a signed off-chain write.
 *
 * **Details**
 *
 * Code `OFFCHAIN_WRITE_FAILED`. Retryable when the gateway failed (a 5xx status or no answer), not when it refused
 * the write. `detail` carries the gateway's message.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class OffchainWriteFailed extends Data.TaggedError("OffchainWriteFailed")<
  EnsforgeError.ReasonFields & { readonly url: string; readonly status?: number | undefined }
> {
  readonly code = "OFFCHAIN_WRITE_FAILED"
  get isRetryable(): boolean {
    return this.status === undefined || this.status >= 500
  }
  readonly hint: string = "Check that the signer owns the name, then send the write again."
  override get message(): string {
    const status = this.status === undefined ? "" : ` (HTTP ${this.status})`

    return internal.withDetail(`The resolver's gateway refused the write${status}`, this.detail)
  }
}

/**
 * The reason behind a `ResolverError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | ResolverNotFound
  | ResolverNotDeployed
  | RecordNotFound
  | RecordInvalid
  | PrimaryNameNotSet
  | PrimaryNameMismatch
  | ResolverProfileUnsupported
  | ResolverOffchain
  | OffchainWriteFailed

/**
 * The name's resolver cannot serve the call. Set a resolver, set the record, or point the name at a resolver that supports it.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a resolver failure)
 *
 * ```ts import.meta.vitest
 * import { ResolverError } from "@ensforge/sdk"
 *
 * const error = new ResolverError.ResolverError({ reason: new ResolverError.ResolverNotFound({}) })
 *
 * error.code // => "RESOLVER_NOT_FOUND"
 * error.isRetryable // => false
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ResolverError extends Data.TaggedError("ResolverError")<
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
    return internal.docsPath("ResolverError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("ResolverError", this.reason._tag)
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
 * Checks whether a value is a `ResolverError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isResolverError = (u: unknown): u is ResolverError => Predicate.hasProperty(u, TypeId)
