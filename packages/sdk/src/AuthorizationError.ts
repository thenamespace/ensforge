/**
 * Failures because the signer may not make the change: not the owner, missing roles, a burned fuse, or a bad signature.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/AuthorizationError" as const

/**
 * The call needs the name's owner.
 *
 * **Details**
 *
 * Code `NOT_OWNER`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NotOwner
  extends Data.TaggedError("NotOwner")<EnsforgeError.ReasonFields & { readonly owner?: Address | undefined }>
{
  readonly code = "NOT_OWNER"
  readonly isRetryable: boolean = false
  readonly hint: string = "Send from the owner's account."
  override get message(): string {
    return internal.withDetail("The account does not own this name", this.detail)
  }
}

/**
 * An ENSv2 registry or resolver refuses the change: the account lacks roles on the resource.
 *
 * **Details**
 *
 * Code `MISSING_ROLES`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class MissingRoles extends Data.TaggedError("MissingRoles")<
  EnsforgeError.ReasonFields & {
    readonly roles: bigint
    readonly roleNames: ReadonlyArray<string>
    readonly resource?: bigint | undefined
  }
> {
  readonly code = "MISSING_ROLES"
  readonly isRetryable: boolean = false
  readonly hint: string = "Ask the name's owner to grant the roles, or send from the owner's account."
  override get message(): string {
    return internal.withDetail(
      this.roleNames.length === 0
        ? "The account is missing roles this change needs"
        : `The account is missing roles this change needs: ${this.roleNames.join(", ")}`,
      this.detail
    )
  }
}

/**
 * The account lacks the admin roles for the roles it grants or revokes.
 *
 * **Details**
 *
 * Code `CANNOT_GRANT_ROLES`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CannotGrantRoles extends Data.TaggedError("CannotGrantRoles")<
  EnsforgeError.ReasonFields & { readonly roles: bigint; readonly roleNames: ReadonlyArray<string> }
> {
  readonly code = "CANNOT_GRANT_ROLES"
  readonly isRetryable: boolean = false
  readonly hint: string = "Granting or revoking a role needs its admin role."
  override get message(): string {
    return internal.withDetail("The account cannot grant or revoke these roles", this.detail)
  }
}

/**
 * The account is neither the owner nor an approved operator.
 *
 * **Details**
 *
 * Code `NOT_APPROVED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NotApproved extends Data.TaggedError("NotApproved")<EnsforgeError.ReasonFields> {
  readonly code = "NOT_APPROVED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Approve the operator first, or send from the owner's account."
  override get message(): string {
    return internal.withDetail("The account is not approved to manage this name", this.detail)
  }
}

/**
 * The NameWrapper refuses the change because of a burned fuse.
 *
 * **Details**
 *
 * Code `FUSE_BURNED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class FuseBurned extends Data.TaggedError("FuseBurned")<EnsforgeError.ReasonFields> {
  readonly code = "FUSE_BURNED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Burned fuses cannot be restored; the change is permanently forbidden until the name expires."
  override get message(): string {
    return internal.withDetail("A burned NameWrapper fuse forbids this change", this.detail)
  }
}

/**
 * The owner lacks the role to transfer, other accounts hold roles on the name, or the receiver refuses name tokens.
 *
 * **Details**
 *
 * Code `TRANSFER_DISALLOWED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class TransferDisallowed extends Data.TaggedError("TransferDisallowed")<EnsforgeError.ReasonFields> {
  readonly code = "TRANSFER_DISALLOWED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Revoke other accounts' roles first, or transfer with `unsafe: true`."
  override get message(): string {
    return internal.withDetail("This name cannot be transferred right now", this.detail)
  }
}

/**
 * The contract rejects the signature: another signer, or another message.
 *
 * **Details**
 *
 * Code `SIGNATURE_INVALID`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SignatureInvalid extends Data.TaggedError("SignatureInvalid")<EnsforgeError.ReasonFields> {
  readonly code = "SIGNATURE_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "Sign again with the account named, for the same name, chains and expiry."
  override get message(): string {
    return internal.withDetail("The signature does not authorize this change", this.detail)
  }
}

/**
 * The signed message's expiry has passed.
 *
 * **Details**
 *
 * Code `SIGNATURE_EXPIRED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SignatureExpired extends Data.TaggedError("SignatureExpired")<EnsforgeError.ReasonFields> {
  readonly code = "SIGNATURE_EXPIRED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Sign again: reverse registrars accept a signature for at most one hour."
  override get message(): string {
    return internal.withDetail("The signature has expired", this.detail)
  }
}

/**
 * The reason behind a `AuthorizationError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | NotOwner
  | MissingRoles
  | CannotGrantRoles
  | NotApproved
  | FuseBurned
  | TransferDisallowed
  | SignatureInvalid
  | SignatureExpired

/**
 * The account the call acts as is not allowed to make the change. Send from an authorized account, or have it authorize this one.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Naming the missing roles)
 *
 * ```ts import.meta.vitest
 * import { AuthorizationError } from "@ensforge/sdk"
 *
 * const error = new AuthorizationError.AuthorizationError({ reason: new AuthorizationError.MissingRoles({ roles: 1n, roleNames: ["ROLE_REGISTRAR"] }) })
 *
 * error.shortMessage // => "The account is missing roles this change needs: ROLE_REGISTRAR"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class AuthorizationError extends Data.TaggedError("AuthorizationError")<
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
    return internal.docsPath("AuthorizationError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("AuthorizationError", this.reason._tag)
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
 * Checks whether a value is a `AuthorizationError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isAuthorizationError = (u: unknown): u is AuthorizationError => Predicate.hasProperty(u, TypeId)
