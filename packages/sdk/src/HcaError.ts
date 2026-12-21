/**
 * Failures of hidden contract accounts (HCAs): a deployment without them, an account that fails its checks, an
 * executor or session that cannot carry a write, and executions that fail or time out.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as Hca from "./Hca.ts"
import * as internal from "./internal/errors/ensforgeError.ts"
import type * as Plan from "./Plan.ts"

const TypeId = "~@ensforge/sdk/HcaError" as const

/**
 * The deployment has no HCA contracts, or the client's chain has no ENS deployment with them.
 *
 * **Details**
 *
 * Code `HCA_UNAVAILABLE`. Retrying fails the same way. Also raised when the factory refuses to deploy the
 * deployment's HCA implementation because its governance withdrew the approval.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaUnavailable
  extends Data.TaggedError("HcaUnavailable")<EnsforgeError.ReasonFields & { readonly chainId: number }>
{
  readonly code = "HCA_UNAVAILABLE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use a chain whose ENS deployment has HCA contracts."
  override get message(): string {
    return internal.withDetail(`HCAs are unavailable on chain ${this.chainId}`, this.detail)
  }
}

/**
 * The HCA fails the checks that make it safe to use: `problems` lists each.
 *
 * **Details**
 *
 * Code `HCA_NOT_VERIFIED`. Retrying fails the same way. `Hca.get` reads the same problems without failing. A
 * deployment the factory cannot initialize (contracts-v2 #508, `VerifiableFactory.InitializationFailed`) fails with it
 * too, without an address.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaNotVerified extends Data.TaggedError("HcaNotVerified")<
  EnsforgeError.ReasonFields & {
    /** The account, unless a deployment failed before it existed. */
    readonly address?: Address | undefined
    readonly problems: ReadonlyArray<Hca.Problem>
  }
> {
  readonly code = "HCA_NOT_VERIFIED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the account with Hca.get and do not use it until its problems are gone."
  override get message(): string {
    const subject = this.address === undefined ? "The HCA" : `The HCA ${this.address}`

    return internal.withDetail(
      this.problems.length === 0
        ? `${subject} is not verified`
        : `${subject} is not verified: ${this.problems.join(", ")}`,
      this.detail
    )
  }
}

/**
 * None of the route's executors can carry the write: it needs what `needs` lists.
 *
 * **Details**
 *
 * Code `HCA_EXECUTOR_UNSUPPORTED`. Retrying fails the same way. `executors` lists the ids of the executors tried.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaExecutorUnsupported extends Data.TaggedError("HcaExecutorUnsupported")<
  EnsforgeError.ReasonFields & {
    readonly needs: ReadonlyArray<"sessions" | "sponsorship" | "deploys" | "send">
    readonly executors: ReadonlyArray<string>
  }
> {
  readonly code = "HCA_EXECUTOR_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass an executor whose capabilities cover what the write needs."
  override get message(): string {
    return internal.withDetail(
      `No executor of the route can carry the write, which needs ${this.needs.join(", ")}`,
      this.detail
    )
  }
}

/**
 * The session's policy refuses a call, so the validator would reject the execution.
 *
 * **Details**
 *
 * Code `HCA_ACTION_NOT_ALLOWED`. Retrying fails the same way. `call` is the refused call, when one is.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaActionNotAllowed extends Data.TaggedError("HcaActionNotAllowed")<
  EnsforgeError.ReasonFields & { readonly call?: Plan.Call | undefined }
> {
  readonly code = "HCA_ACTION_NOT_ALLOWED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Send the write as the owner, or authorize a session whose policy allows it."
  override get message(): string {
    return internal.withDetail("The HCA session does not allow the call", this.detail)
  }
}

/**
 * The session cannot be used: `problem` says why.
 *
 * **Details**
 *
 * Code `HCA_SESSION_INVALID`. Retrying fails the same way.
 *
 * - `chain`: it was signed for another chain.
 * - `expired`: its `validUntil` has passed.
 * - `revoked`: the HCA's session nonce moved past it.
 * - `signing-domain`: it was signed under the other EIP-712 domain than the deployment's validator checks.
 * - `account`: it belongs to another HCA than the route's.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaSessionInvalid extends Data.TaggedError("HcaSessionInvalid")<
  EnsforgeError.ReasonFields & { readonly problem: "chain" | "expired" | "revoked" | "signing-domain" | "account" }
> {
  readonly code = "HCA_SESSION_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "Authorize a new session with HcaSession.authorize."
  override get message(): string {
    return internal.withDetail(`The HCA session is invalid: ${this.problem}`, this.detail)
  }
}

/**
 * The bundler refused the UserOperation.
 *
 * **Details**
 *
 * Code `HCA_BUNDLER_REJECTED`. Retrying can succeed once the bundler's conditions (gas prices, nonces) change.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaBundlerRejected extends Data.TaggedError("HcaBundlerRejected")<EnsforgeError.ReasonFields> {
  readonly code = "HCA_BUNDLER_REJECTED"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry, or send through another executor."
  override get message(): string {
    return internal.withDetail("The bundler refused the UserOperation", this.detail)
  }
}

/**
 * The paymaster refused to sponsor the execution.
 *
 * **Details**
 *
 * Code `HCA_PAYMASTER_REJECTED`. Retrying fails the same way until the paymaster's policy allows it.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaPaymasterRejected extends Data.TaggedError("HcaPaymasterRejected")<EnsforgeError.ReasonFields> {
  readonly code = "HCA_PAYMASTER_REJECTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the paymaster's sponsorship policy, or send without sponsorship."
  override get message(): string {
    return internal.withDetail("The paymaster refused to sponsor the execution", this.detail)
  }
}

/**
 * An executor could not run or follow an execution: a custom executor or the Rhinestone SDK rejected with a foreign
 * error, or a resumed reference names no executor of the route. A reverted execution fails with `ChainError`
 * (`TransactionReverted`) instead.
 *
 * **Details**
 *
 * Code `HCA_EXECUTION_FAILED`. Retrying fails the same way unless the cause was transient.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaExecutionFailed
  extends Data.TaggedError("HcaExecutionFailed")<EnsforgeError.ReasonFields & { readonly executor: string }>
{
  readonly code = "HCA_EXECUTION_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the cause, then send again."
  override get message(): string {
    return internal.withDetail(`The HCA execution through ${this.executor} failed`, this.detail)
  }
}

/**
 * An execution through `executor` stayed pending past its timeout. `reference` is the UserOperation hash or intent
 * id to look it up by.
 *
 * **Details**
 *
 * Code `HCA_EXECUTION_TIMEOUT`. The execution may still land: check `reference` before sending again.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaExecutionTimeout extends Data.TaggedError("HcaExecutionTimeout")<
  EnsforgeError.ReasonFields & { readonly executor: string; readonly reference: string }
> {
  readonly code = "HCA_EXECUTION_TIMEOUT"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check whether the execution landed, then resume the write."
  override get message(): string {
    return internal.withDetail(
      `The HCA execution ${this.reference} through ${this.executor} is still pending`,
      this.detail
    )
  }
}

/**
 * The HCA cannot upgrade to `implementation`: the upgrade set does not approve it (or it does not accept the
 * current implementation), or the HCA runs it already.
 *
 * **Details**
 *
 * Code `HCA_UPGRADE_NOT_ALLOWED`. Retrying fails the same way. `Hca.getUpgrade` reads the same answer. An undeployed
 * HCA fails with `reason: "not-approved"`.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaUpgradeNotAllowed extends Data.TaggedError("HcaUpgradeNotAllowed")<
  EnsforgeError.ReasonFields & { readonly implementation: Address; readonly reason: "not-approved" | "same" }
> {
  readonly code = "HCA_UPGRADE_NOT_ALLOWED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Read the upgrade with Hca.getUpgrade, and upgrade only to an approved implementation."
  override get message(): string {
    return internal.withDetail(
      this.reason === "same"
        ? `The HCA runs ${this.implementation} already`
        : `The HCA cannot upgrade to ${this.implementation}`,
      this.detail
    )
  }
}

/**
 * The Rhinestone SDK the app passed is not the version the executor needs: it derives another account address.
 *
 * **Details**
 *
 * Code `HCA_SDK_UNSUPPORTED`. Retrying fails the same way. The executor needs `@rhinestone/sdk@1.22.0` with the ENS
 * app's patch.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaSdkUnsupported extends Data.TaggedError("HcaSdkUnsupported")<EnsforgeError.ReasonFields> {
  readonly code = "HCA_SDK_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Install @rhinestone/sdk@1.22.0 with the ENS app's patch."
  override get message(): string {
    return internal.withDetail("The Rhinestone SDK is not supported", this.detail)
  }
}

/**
 * The orchestrator's route breaks the request or the session's refund caps: `violations` lists each.
 *
 * **Details**
 *
 * Code `HCA_ROUTE_REJECTED`. Nothing was signed. Retrying asks for a new route, which may comply.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaRouteRejected extends Data.TaggedError("HcaRouteRejected")<
  EnsforgeError.ReasonFields & { readonly violations: ReadonlyArray<string> }
> {
  readonly code = "HCA_ROUTE_REJECTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Send again for a new route, or raise the session's refund caps."
  override get message(): string {
    return internal.withDetail(`The intent route was refused: ${this.violations.join("; ")}`, this.detail)
  }
}

/**
 * The reason behind an `HcaError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | HcaUnavailable
  | HcaNotVerified
  | HcaExecutorUnsupported
  | HcaActionNotAllowed
  | HcaSessionInvalid
  | HcaBundlerRejected
  | HcaPaymasterRejected
  | HcaExecutionFailed
  | HcaExecutionTimeout
  | HcaUpgradeNotAllowed
  | HcaSdkUnsupported
  | HcaRouteRejected

/**
 * A hidden contract account (HCA) could not be read, verified or used, or an execution through it failed.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the Effect
 * API. The context fields say where it happened, when known.
 *
 * **Example** (An HCA with problems)
 *
 * ```ts import.meta.vitest
 * import { HcaError } from "@ensforge/sdk"
 *
 * const error = new HcaError.HcaError({
 *   reason: new HcaError.HcaNotVerified({
 *     address: "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8",
 *     problems: ["owner-mismatch"]
 *   })
 * })
 *
 * error.code // => "HCA_NOT_VERIFIED"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class HcaError extends Data.TaggedError("HcaError")<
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
    return internal.docsPath("HcaError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("HcaError", this.reason._tag)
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
 * Checks whether a value is an `HcaError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isHcaError = (u: unknown): u is HcaError => Predicate.hasProperty(u, TypeId)
