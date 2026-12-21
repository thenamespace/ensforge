/**
 * Failures migrating a name from ENSv1 to ENSv2: what blocks it, what is left to do, and what the chain holds after
 * the migration confirmed.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"
import type * as Migration from "./Migration.ts"

const TypeId = "~@ensforge/sdk/MigrationError" as const

/**
 * A name cannot migrate now: `blockers` says why.
 *
 * **Details**
 *
 * Code `NOT_ELIGIBLE`. Retrying fails the same way until each blocker is cleared, for example by renewing the name,
 * migrating its parent first or running `Wrapper.sync`. `Migration.get` reads the blockers known before planning; the
 * rest appear only when `Migration.migrate` plans.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NotEligible extends Data.TaggedError("NotEligible")<
  EnsforgeError.ReasonFields & { readonly name: string; readonly blockers: ReadonlyArray<Migration.Blocker> }
> {
  readonly code = "NOT_ELIGIBLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the blockers with Migration.get and clear them first."
  override get message(): string {
    return internal.withDetail(`${this.name} cannot migrate: ${this.blockers.join(", ")}`, this.detail)
  }
}

/**
 * The name is on ENSv2 already, and a resumed migration has nothing left to do for it.
 *
 * **Details**
 *
 * Code `ALREADY_MIGRATED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class AlreadyMigrated
  extends Data.TaggedError("AlreadyMigrated")<EnsforgeError.ReasonFields & { readonly name: string }>
{
  readonly code = "ALREADY_MIGRATED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Nothing is left to migrate for this name."
  override get message(): string {
    return internal.withDetail(`${this.name} has migrated already`, this.detail)
  }
}

/**
 * The name's records cannot all be known, so copying them could lose some.
 *
 * **Details**
 *
 * Code `RECORDS_UNKNOWN`. `keys` lists what could not be read: empty when no indexer lists the keys at all. Pass the
 * name's `records`, or `allowIncompleteRecords` to copy only what can be read.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RecordsUnknown extends Data.TaggedError("RecordsUnknown")<
  EnsforgeError.ReasonFields & { readonly name: string; readonly keys: ReadonlyArray<string> }
> {
  readonly code = "RECORDS_UNKNOWN"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass the name's records, or allowIncompleteRecords to copy what can be read."
  override get message(): string {
    return internal.withDetail(`The records of ${this.name} cannot all be read`, this.detail)
  }
}

/**
 * A step that only a locked name takes was asked of a name that is not locked (`cannotUnwrap` not burned).
 *
 * **Details**
 *
 * Code `NAME_NOT_LOCKED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NotLocked extends Data.TaggedError("NotLocked")<EnsforgeError.ReasonFields & { readonly name: string }> {
  readonly code = "NAME_NOT_LOCKED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Migrate the name without the locked-only option."
  override get message(): string {
    return internal.withDetail(`${this.name} is not locked`, this.detail)
  }
}

/**
 * One field the chain holds differently from what the migration planned.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Difference {
  readonly name: string
  /** What differs, such as `owner`, `resolver`, `subregistry` or `text:url`. */
  readonly field: string
  readonly expected: string | null
  readonly actual: string | null
}

/**
 * The migration confirmed, but ENSv2 does not hold what it planned.
 *
 * **Details**
 *
 * Code `VERIFICATION_FAILED`. Every transaction succeeded; `differences` lists each field that differs. Retrying
 * fails the same way: read the names, then migrate again with `resume`.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class VerificationFailed extends Data.TaggedError("VerificationFailed")<
  EnsforgeError.ReasonFields & { readonly differences: ReadonlyArray<Difference> }
> {
  readonly code = "VERIFICATION_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the names' ENSv2 state, then migrate again with resume."
  override get message(): string {
    return internal.withDetail(
      `The migration confirmed with ${this.differences.length} difference(s) from its plan`,
      this.detail
    )
  }
}

/**
 * The reason behind a `MigrationError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason = NotEligible | AlreadyMigrated | RecordsUnknown | NotLocked | VerificationFailed

/**
 * Migrating a name from ENSv1 to ENSv2 failed, before anything was sent or after the plan confirmed.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (A blocked name)
 *
 * ```ts import.meta.vitest
 * import { MigrationError } from "@ensforge/sdk"
 *
 * const error = new MigrationError.MigrationError({
 *   reason: new MigrationError.NotEligible({ name: "nick.eth", blockers: ["expired"] })
 * })
 *
 * error.code // => "NOT_ELIGIBLE"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class MigrationError extends Data.TaggedError("MigrationError")<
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
    return internal.docsPath("MigrationError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("MigrationError", this.reason._tag)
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
 * Checks whether a value is a `MigrationError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isMigrationError = (u: unknown): u is MigrationError => Predicate.hasProperty(u, TypeId)
