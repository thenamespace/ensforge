/**
 * Failures caused by the state of a name: registered or not, expired, wrapped, locked, migrated, or managed elsewhere.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/NameError" as const

/**
 * Registration found the name taken.
 *
 * **Details**
 *
 * Code `NAME_NOT_AVAILABLE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameNotAvailable extends Data.TaggedError("NameNotAvailable")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_NOT_AVAILABLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Choose another name, or wait for it to expire."
  override get message(): string {
    return internal.withDetail("The name is already registered", this.detail)
  }
}

/**
 * The call needs a registered name.
 *
 * **Details**
 *
 * Code `NAME_NOT_REGISTERED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameNotRegistered extends Data.TaggedError("NameNotRegistered")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_NOT_REGISTERED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Register the name first."
  override get message(): string {
    return internal.withDetail("The name is not registered", this.detail)
  }
}

/**
 * The name lives in an L2 registry or an off-chain database its parent's resolver reads.
 *
 * **Details**
 *
 * Code `NAME_EXTERNAL`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameExternal extends Data.TaggedError("NameExternal")<
  EnsforgeError.ReasonFields & { readonly chainId?: number | undefined; readonly provider?: string | undefined }
> {
  readonly code = "NAME_EXTERNAL"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Its parent's namespace manages it (an L2, or a provider's app or API); ENS writes cannot change it."
  override get message(): string {
    return internal.withDetail("The name is not in ENS's registries: its parent's resolver serves it", this.detail)
  }
}

/**
 * A registrar holds the name in reserve, such as ENSv2 holding a migrating ENSv1 name.
 *
 * **Details**
 *
 * Code `NAME_RESERVED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameReserved extends Data.TaggedError("NameReserved")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_RESERVED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Reserved names are released by their reserver; choose another name."
  override get message(): string {
    return internal.withDetail("The name is reserved", this.detail)
  }
}

/**
 * The name's registration has lapsed.
 *
 * **Details**
 *
 * Code `NAME_EXPIRED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameExpired
  extends Data.TaggedError("NameExpired")<EnsforgeError.ReasonFields & { readonly expiry?: bigint | undefined }>
{
  readonly code = "NAME_EXPIRED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Renew the name during its grace period, or register it again after."
  override get message(): string {
    return internal.withDetail("The name has expired", this.detail)
  }
}

/**
 * The registrar refuses to renew the name.
 *
 * **Details**
 *
 * Code `NAME_NOT_RENEWABLE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameNotRenewable extends Data.TaggedError("NameNotRenewable")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_NOT_RENEWABLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Only names their registrar can extend renew; check the name's registrar."
  override get message(): string {
    return internal.withDetail("The name cannot be renewed", this.detail)
  }
}

/**
 * A renewal to a date finds every name already past it.
 *
 * **Details**
 *
 * Code `NAME_ALREADY_RENEWED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameAlreadyRenewed extends Data.TaggedError("NameAlreadyRenewed")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_ALREADY_RENEWED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Nothing is left to renew; a retry with the same `until` renews only names still short of it."
  override get message(): string {
    return internal.withDetail("Every name already expires at or after `until`", this.detail)
  }
}

/**
 * The NameWrapper's `CANNOT_UNWRAP` fuse is burned.
 *
 * **Details**
 *
 * Code `NAME_LOCKED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameLocked extends Data.TaggedError("NameLocked")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_LOCKED"
  readonly isRetryable: boolean = false
  readonly hint: string = "A locked name cannot be unwrapped or have its fuses changed."
  override get message(): string {
    return internal.withDetail("The name is locked", this.detail)
  }
}

/**
 * The call needs a wrapped name.
 *
 * **Details**
 *
 * Code `NAME_NOT_WRAPPED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameNotWrapped extends Data.TaggedError("NameNotWrapped")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_NOT_WRAPPED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Wrap the name first, or call the unwrapped variant."
  override get message(): string {
    return internal.withDetail("The name is not wrapped in the NameWrapper", this.detail)
  }
}

/**
 * The call needs an unwrapped name.
 *
 * **Details**
 *
 * Code `NAME_WRAPPED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameWrapped extends Data.TaggedError("NameWrapped")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_WRAPPED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Unwrap the name first, or call the wrapped variant."
  override get message(): string {
    return internal.withDetail("The name is already wrapped in the NameWrapper", this.detail)
  }
}

/**
 * Removing or replacing the name would orphan its subnames.
 *
 * **Details**
 *
 * Code `NAME_HAS_SUBNAMES`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameHasSubnames extends Data.TaggedError("NameHasSubnames")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_HAS_SUBNAMES"
  readonly isRetryable: boolean = false
  readonly hint: string = "Remove its subnames first, or pass `allowOrphanedSubnames: true`."
  override get message(): string {
    return internal.withDetail("The name has subnames, which would keep resolving without it", this.detail)
  }
}

/**
 * An ancestor moved to ENSv2 without the name, or ENSv2 holds no reservation for it.
 *
 * **Details**
 *
 * Code `NAME_UNREACHABLE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameUnreachable extends Data.TaggedError("NameUnreachable")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_UNREACHABLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Ask the parent's owner to recreate the name in ENSv2."
  override get message(): string {
    return internal.withDetail("ENSv2 resolution no longer reaches this ENSv1 name", this.detail)
  }
}

/**
 * The call is only possible once the name is on ENSv2.
 *
 * **Details**
 *
 * Code `NAME_REQUIRES_MIGRATION`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameRequiresMigration extends Data.TaggedError("NameRequiresMigration")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_REQUIRES_MIGRATION"
  readonly isRetryable: boolean = false
  readonly hint: string = "Migrate the name to ENSv2 first."
  override get message(): string {
    return internal.withDetail("The name must be migrated to ENSv2 first", this.detail)
  }
}

/**
 * Migrating a subname needs its parent on ENSv2.
 *
 * **Details**
 *
 * Code `PARENT_NOT_MIGRATED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ParentNotMigrated extends Data.TaggedError("ParentNotMigrated")<EnsforgeError.ReasonFields> {
  readonly code = "PARENT_NOT_MIGRATED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Migrate the parent first."
  override get message(): string {
    return internal.withDetail("The parent name has not been migrated to ENSv2", this.detail)
  }
}

/**
 * Transferring the name would leave others in control of its subregistry.
 *
 * **Details**
 *
 * Code `REGISTRY_NOT_EMANCIPATED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RegistryNotEmancipated extends Data.TaggedError("RegistryNotEmancipated")<EnsforgeError.ReasonFields> {
  readonly code = "REGISTRY_NOT_EMANCIPATED"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Transfer with `unsafe: true` to move it anyway; the registry's root role holders keep control of its names."
  override get message(): string {
    return internal.withDetail("The registry is not emancipated, so this transfer is unsafe", this.detail)
  }
}

/**
 * Setting a subregistry would replace one that holds names.
 *
 * **Details**
 *
 * Code `SUBREGISTRY_EXISTS`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SubregistryExists extends Data.TaggedError("SubregistryExists")<EnsforgeError.ReasonFields> {
  readonly code = "SUBREGISTRY_EXISTS"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass `replace: true` to replace it anyway."
  override get message(): string {
    return internal.withDetail(
      "The name already has a subregistry; replacing it orphans every subname in it",
      this.detail
    )
  }
}

/**
 * No ENSv2 registry holds the name or its parent.
 *
 * **Details**
 *
 * Code `REGISTRY_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RegistryNotFound extends Data.TaggedError("RegistryNotFound")<EnsforgeError.ReasonFields> {
  readonly code = "REGISTRY_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the name, or create its registry first."
  override get message(): string {
    return internal.withDetail("No registry was found for this name", this.detail)
  }
}

/**
 * The operation does not apply to the name in its current state.
 *
 * **Details**
 *
 * Code `UNSUPPORTED_PROTOCOL`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class UnsupportedProtocol
  extends Data.TaggedError("UnsupportedProtocol")<EnsforgeError.ReasonFields & { readonly operation: string }>
{
  readonly code = "UNSUPPORTED_PROTOCOL"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use the operation's counterpart for the name's current state; its TSDoc says which."
  override get message(): string {
    return internal.withDetail(`${this.operation} does not apply to this name in its current state`, this.detail)
  }
}

/**
 * The name cannot be migrated to ENSv2 yet.
 *
 * **Details**
 *
 * Code `NOT_ELIGIBLE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NotEligible
  extends Data.TaggedError("NotEligible")<EnsforgeError.ReasonFields & { readonly blockers: ReadonlyArray<string> }>
{
  readonly code = "NOT_ELIGIBLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Resolve each blocker in `blockers`, then migrate."
  override get message(): string {
    return internal.withDetail(
      this.blockers.length === 0
        ? "The name cannot be migrated to ENSv2 yet"
        : `The name cannot be migrated to ENSv2 yet: ${this.blockers.join(", ")}`,
      this.detail
    )
  }
}

/**
 * The name was migrated before.
 *
 * **Details**
 *
 * Code `ALREADY_MIGRATED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class AlreadyMigrated extends Data.TaggedError("AlreadyMigrated")<EnsforgeError.ReasonFields> {
  readonly code = "ALREADY_MIGRATED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Nothing to migrate; manage the name on ENSv2."
  override get message(): string {
    return internal.withDetail("The name is already on ENSv2", this.detail)
  }
}

/**
 * The locked migration route needs a locked wrapped name.
 *
 * **Details**
 *
 * Code `NAME_NOT_LOCKED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameNotLocked extends Data.TaggedError("NameNotLocked")<EnsforgeError.ReasonFields> {
  readonly code = "NAME_NOT_LOCKED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Migrate it through the unlocked route."
  override get message(): string {
    return internal.withDetail(
      "The wrapped name is not locked, so it cannot use the locked migration route",
      this.detail
    )
  }
}

/**
 * The reason behind a `NameError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | NameNotAvailable
  | NameNotRegistered
  | NameExternal
  | NameReserved
  | NameExpired
  | NameNotRenewable
  | NameAlreadyRenewed
  | NameLocked
  | NameNotWrapped
  | NameWrapped
  | NameHasSubnames
  | NameUnreachable
  | NameRequiresMigration
  | ParentNotMigrated
  | RegistryNotEmancipated
  | SubregistryExists
  | RegistryNotFound
  | UnsupportedProtocol
  | NotEligible
  | AlreadyMigrated
  | NameNotLocked

/**
 * The name's current state does not allow the call. Read the name's state, then change it or choose another name.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a name state failure)
 *
 * ```ts import.meta.vitest
 * import { NameError } from "@ensforge/sdk"
 *
 * const error = new NameError.NameError({ reason: new NameError.NameExpired({}), ensName: "nick.eth" })
 *
 * error.code // => "NAME_EXPIRED"
 * error.metaMessages.includes("Name: nick.eth") // => true
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NameError extends Data.TaggedError("NameError")<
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
    return internal.docsPath("NameError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("NameError", this.reason._tag)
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
 * Checks whether a value is a `NameError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isNameError = (u: unknown): u is NameError => Predicate.hasProperty(u, TypeId)
