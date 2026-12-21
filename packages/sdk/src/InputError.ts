/**
 * Failures in the values passed to a call: names, addresses, records, durations and other arguments.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/InputError" as const

/**
 * The value is not a valid ENS name, or a registrar refuses the label.
 *
 * **Details**
 *
 * Code `INVALID_NAME`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidName
  extends Data.TaggedError("InvalidName")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_NAME"
  readonly isRetryable: boolean = false
  readonly hint: string = "Names must normalize under ENSIP-15, such as `nick.eth`."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid ENS name`, this.detail)
  }
}

/**
 * The value is not a valid address, or the zero address where an account is needed.
 *
 * **Details**
 *
 * Code `INVALID_ADDRESS`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidAddress
  extends Data.TaggedError("InvalidAddress")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_ADDRESS"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass a 20-byte hex address, such as `0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045`."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid address`, this.detail)
  }
}

/**
 * The value is not a coin type ensforge knows (ENSIP-9 and ENSIP-11).
 *
 * **Details**
 *
 * Code `INVALID_COIN_TYPE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidCoinType
  extends Data.TaggedError("InvalidCoinType")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_COIN_TYPE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass a symbol (`btc`), `{ chainId }` or a numeric coin type."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a known coin type`, this.detail)
  }
}

/**
 * The value is not a content hash ensforge can encode (ENSIP-7).
 *
 * **Details**
 *
 * Code `INVALID_CONTENT_HASH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidContentHash
  extends Data.TaggedError("InvalidContentHash")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_CONTENT_HASH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use a URI such as `ipfs://…`, `ipns://…`, `bzz://…` or `ar://…`."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid content hash`, this.detail)
  }
}

/**
 * The value is not an ERC-7930 interoperable address ensforge can encode or decode.
 *
 * **Details**
 *
 * Code `INVALID_INTEROP_ADDRESS`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidInteropAddress
  extends Data.TaggedError("InvalidInteropAddress")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_INTEROP_ADDRESS"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass ERC-7930 bytes, such as `0x00010000010114` followed by a 20-byte address."
  override get message(): string {
    return internal.withDetail(
      `${internal.describeInput(this.input)} is not a valid ERC-7930 interoperable address`,
      this.detail
    )
  }
}

/**
 * A record value cannot be encoded for its record type.
 *
 * **Details**
 *
 * Code `INVALID_RECORD_VALUE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidRecordValue extends Data.TaggedError("InvalidRecordValue")<
  EnsforgeError.ReasonFields & { readonly input: unknown; readonly record?: string | undefined }
> {
  readonly code = "INVALID_RECORD_VALUE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the record's format in its TSDoc."
  override get message(): string {
    return internal.withDetail(
      this.record === undefined
        ? `${internal.describeInput(this.input)} is not a valid record value`
        : `${internal.describeInput(this.input)} is not a valid value for ${this.record}`,
      this.detail
    )
  }
}

/**
 * The value is not a valid duration.
 *
 * **Details**
 *
 * Code `INVALID_DURATION`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidDuration
  extends Data.TaggedError("InvalidDuration")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_DURATION"
  readonly isRetryable: boolean = false
  readonly hint: string = "Durations are bigint seconds, such as `31_536_000n` for a year."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid duration`, this.detail)
  }
}

/**
 * An expiry is in the past, earlier than the current one, or further ahead than the contract allows.
 *
 * **Details**
 *
 * Code `INVALID_EXPIRY`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidExpiry extends Data.TaggedError("InvalidExpiry")<EnsforgeError.ReasonFields> {
  readonly code = "INVALID_EXPIRY"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass an expiry after the chain's current time and after the current expiry."
  override get message(): string {
    return internal.withDetail("The expiry is in the past, or earlier than the current expiry", this.detail)
  }
}

/**
 * The value is not a valid role bitmap for the contract, or a role already has its maximum number of holders.
 *
 * **Details**
 *
 * Code `INVALID_ROLES`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidRoles
  extends Data.TaggedError("InvalidRoles")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_ROLES"
  readonly isRetryable: boolean = false
  readonly hint: string = "Build the bitmap from `Roles` in `@ensforge/contracts`."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid role bitmap`, this.detail)
  }
}

/**
 * A fuse name the NameWrapper does not define.
 *
 * **Details**
 *
 * Code `INVALID_FUSES`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidFuses
  extends Data.TaggedError("InvalidFuses")<EnsforgeError.ReasonFields & { readonly input: unknown }>
{
  readonly code = "INVALID_FUSES"
  readonly isRetryable: boolean = false
  readonly hint: string = "Name fuses from `Wrapper.fuses`."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a NameWrapper fuse`, this.detail)
  }
}

/**
 * A deterministic deploy would land on an address that already has code.
 *
 * **Details**
 *
 * Code `SALT_TAKEN`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SaltTaken
  extends Data.TaggedError("SaltTaken")<EnsforgeError.ReasonFields & { readonly address: Address }>
{
  readonly code = "SALT_TAKEN"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use the existing contract, or pass another `salt`."
  override get message(): string {
    return internal.withDetail("A contract was already deployed with this salt", this.detail)
  }
}

/**
 * The contract refuses an upgrade to the given implementation, or an upgrade that nests another.
 *
 * **Details**
 *
 * Code `UPGRADE_NOT_APPROVED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class UpgradeNotApproved extends Data.TaggedError("UpgradeNotApproved")<
  EnsforgeError.ReasonFields & { readonly implementation?: Address | undefined }
> {
  readonly code = "UPGRADE_NOT_APPROVED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Upgrade to an implementation the factory approves."
  override get message(): string {
    return internal.withDetail("The upgrade target is not an approved implementation", this.detail)
  }
}

/**
 * A migration or resolver change must copy records that neither the call nor the indexer lists.
 *
 * **Details**
 *
 * Code `RECORDS_UNKNOWN`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RecordsUnknown extends Data.TaggedError("RecordsUnknown")<EnsforgeError.ReasonFields> {
  readonly code = "RECORDS_UNKNOWN"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass the records to copy, or configure an indexer that knows them."
  override get message(): string {
    return internal.withDetail("The name's records are not known, so they cannot be copied", this.detail)
  }
}

/**
 * An argument other than a name, address or record is malformed, such as an unknown step id.
 *
 * **Details**
 *
 * Code `INVALID_ARGUMENT`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidArgument extends Data.TaggedError("InvalidArgument")<
  EnsforgeError.ReasonFields & { readonly argument: string; readonly input?: unknown }
> {
  readonly code = "INVALID_ARGUMENT"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the argument against the function's TSDoc."
  override get message(): string {
    return internal.withDetail(`${internal.describeInput(this.input)} is not a valid \`${this.argument}\``, this.detail)
  }
}

/**
 * The reason behind a `InputError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | InvalidName
  | InvalidAddress
  | InvalidCoinType
  | InvalidContentHash
  | InvalidInteropAddress
  | InvalidRecordValue
  | InvalidDuration
  | InvalidExpiry
  | InvalidRoles
  | InvalidFuses
  | SaltTaken
  | UpgradeNotApproved
  | RecordsUnknown
  | InvalidArgument

/**
 * A value passed to the call is invalid. Change the input; retrying the same call fails the same way.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading an invalid input)
 *
 * ```ts import.meta.vitest
 * import { InputError } from "@ensforge/sdk"
 *
 * const error = new InputError.InputError({ reason: new InputError.InvalidAddress({ input: "0x12" }) })
 *
 * error.code // => "INVALID_ADDRESS"
 * error.shortMessage // => "\"0x12\" is not a valid address"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InputError extends Data.TaggedError("InputError")<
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
    return internal.docsPath("InputError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("InputError", this.reason._tag)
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
 * Checks whether a value is a `InputError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isInputError = (u: unknown): u is InputError => Predicate.hasProperty(u, TypeId)
