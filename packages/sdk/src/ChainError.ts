/**
 * Failures talking to a chain: the transport, the node's answer, a reverted call or transaction, and receipts.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address, Hex } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/ChainError" as const

/**
 * The transport failed, or the node answered with an error ensforge has no reason for.
 *
 * **Details**
 *
 * Code `RPC_REQUEST_FAILED`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RpcRequestFailed extends Data.TaggedError("RpcRequestFailed")<
  EnsforgeError.ReasonFields & {
    readonly method?: string | undefined
    readonly url?: string | undefined
    readonly status?: number | undefined
  }
> {
  readonly code = "RPC_REQUEST_FAILED"
  readonly isRetryable: boolean = true
  readonly hint: string = "Check the RPC URL and that the node is reachable."
  override get message(): string {
    return internal.withDetail("The RPC request failed", this.detail)
  }
}

/**
 * The node did not answer within the transport's timeout.
 *
 * **Details**
 *
 * Code `RPC_TIMEOUT`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RpcTimeout extends Data.TaggedError("RpcTimeout")<
  EnsforgeError.ReasonFields & { readonly method?: string | undefined; readonly url?: string | undefined }
> {
  readonly code = "RPC_TIMEOUT"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry, or raise the transport's `timeout`."
  override get message(): string {
    return internal.withDetail("The RPC request timed out", this.detail)
  }
}

/**
 * The provider answered HTTP 429 or a limit-exceeded error.
 *
 * **Details**
 *
 * Code `RATE_LIMITED`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class RateLimited
  extends Data.TaggedError("RateLimited")<EnsforgeError.ReasonFields & { readonly url?: string | undefined }>
{
  readonly code = "RATE_LIMITED"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry later, or use an RPC URL with a higher limit."
  override get message(): string {
    return internal.withDetail("The RPC provider is rate limiting requests", this.detail)
  }
}

/**
 * The same range fails again, so it is not retryable.
 *
 * **Details**
 *
 * Code `LOG_RANGE_TOO_LARGE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class LogRangeTooLarge extends Data.TaggedError("LogRangeTooLarge")<EnsforgeError.ReasonFields> {
  readonly code = "LOG_RANGE_TOO_LARGE"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Narrow the block range, use an RPC URL with wider log ranges, or use the indexer for history."
  override get message(): string {
    return internal.withDetail("The RPC provider's eth_getLogs limits make this block range too large", this.detail)
  }
}

/**
 * A call reverted with an error ensforge has no reason for.
 *
 * **Details**
 *
 * Code `CONTRACT_REVERTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ContractReverted extends Data.TaggedError("ContractReverted")<
  EnsforgeError.ReasonFields & {
    readonly errorName?: string | undefined
    readonly args?: ReadonlyArray<unknown> | undefined
    readonly data?: Hex | undefined
  }
> {
  readonly code = "CONTRACT_REVERTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Decode `data` with the contract's ABI to see why it reverted."
  override get message(): string {
    return internal.withDetail(
      this.errorName === undefined ? "The contract call reverted" : `The contract call reverted with ${this.errorName}`,
      this.detail
    )
  }
}

/**
 * A mined transaction has a failed status.
 *
 * **Details**
 *
 * Code `TRANSACTION_REVERTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class TransactionReverted
  extends Data.TaggedError("TransactionReverted")<EnsforgeError.ReasonFields & { readonly hash: Hex }>
{
  readonly code = "TRANSACTION_REVERTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Simulate the transaction to see why it reverted."
  override get message(): string {
    return internal.withDetail("The transaction reverted on-chain", this.detail)
  }
}

/**
 * The wallet replaced a transaction with another of the same nonce that runs something else: cancelled it, or sent
 * other calls. The replaced calls never ran.
 *
 * **Details**
 *
 * Code `TRANSACTION_REPLACED`. `hash` is the transaction that was sent, `replacement` the one that took its nonce,
 * and `replacedBy` says how they differ. A replacement that only changed the fees (a speed-up) is no failure: the
 * write goes on with it. Retrying sends the calls again.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class TransactionReplaced extends Data.TaggedError("TransactionReplaced")<
  EnsforgeError.ReasonFields & {
    readonly hash: Hex
    readonly replacement: Hex
    readonly replacedBy: "cancelled" | "replaced"
  }
> {
  readonly code = "TRANSACTION_REPLACED"
  readonly isRetryable: boolean = true
  readonly hint: string = "The transaction was cancelled or replaced in the wallet; send the write again."
  override get message(): string {
    return internal.withDetail(
      this.replacedBy === "cancelled"
        ? "The transaction was cancelled before it ran"
        : "The transaction was replaced by another one before it ran",
      this.detail
    )
  }
}

/**
 * An EIP-5792 bundle the wallet did not send atomically stopped part way: some of its calls landed, the rest did not.
 *
 * **Details**
 *
 * Code `BUNDLE_PARTIALLY_LANDED`. `hashes` are the transactions that landed, in order. Retrying fails the same way:
 * `Write.resume` never sends a landed call again, so send the calls that did not land as a new write.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class BundlePartiallyLanded extends Data.TaggedError("BundlePartiallyLanded")<
  EnsforgeError.ReasonFields & { readonly bundleId: string; readonly hashes: ReadonlyArray<Hex> }
> {
  readonly code = "BUNDLE_PARTIALLY_LANDED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check which calls landed (`hashes`), then send the others as a new write."
  override get message(): string {
    return internal.withDetail("Only some of the bundle's calls landed", this.detail)
  }
}

/**
 * A Safe executed a transaction its owners signed, and the transaction's calls failed: the Safe logged
 * `ExecutionFailure`.
 *
 * **Details**
 *
 * Code `SAFE_EXECUTION_FAILED`. `safeTxHash` is the Safe transaction the owners signed, and `hash` the transaction
 * that executed it. The Safe used its nonce, so the calls never run. Retrying the same calls likely fails the same
 * way: simulate them from the Safe first.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SafeExecutionFailed extends Data.TaggedError("SafeExecutionFailed")<
  EnsforgeError.ReasonFields & { readonly safe: Address; readonly safeTxHash: Hex; readonly hash: Hex }
> {
  readonly code = "SAFE_EXECUTION_FAILED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Simulate the calls from the Safe to see why they failed, then propose them again."
  override get message(): string {
    return internal.withDetail("The Safe executed the transaction, and its calls failed", this.detail)
  }
}

/**
 * No receipt arrived within the timeout. From a Safe, its owners did not sign and execute the Safe transaction
 * (`safeTxHash`) in time.
 *
 * **Details**
 *
 * Code `RECEIPT_TIMEOUT`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ReceiptTimeout extends Data.TaggedError("ReceiptTimeout")<
  EnsforgeError.ReasonFields & {
    readonly hash?: Hex | undefined
    readonly bundleId?: string | undefined
    /** The Safe transaction that was still waiting for its owners. */
    readonly safeTxHash?: Hex | undefined
  }
> {
  readonly code = "RECEIPT_TIMEOUT"
  readonly isRetryable: boolean = false
  readonly hint: string = "The transaction may still confirm; check it by hash before retrying."
  override get message(): string {
    return internal.withDetail("Timed out waiting for the transaction receipt", this.detail)
  }
}

/**
 * The node refused the nonce: too low or too high.
 *
 * **Details**
 *
 * Code `NONCE_CONFLICT`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class NonceConflict extends Data.TaggedError("NonceConflict")<EnsforgeError.ReasonFields> {
  readonly code = "NONCE_CONFLICT"
  readonly isRetryable: boolean = true
  readonly hint: string = "Wait for pending transactions to confirm, then retry."
  override get message(): string {
    return internal.withDetail("The transaction nonce conflicts with another transaction", this.detail)
  }
}

/**
 * The node cannot simulate what was asked: it lacks `eth_simulateV1`, or ignores the block times a simulation sets.
 *
 * **Details**
 *
 * Code `SIMULATION_UNSUPPORTED`. Retrying the same node fails again.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class SimulationUnsupported extends Data.TaggedError("SimulationUnsupported")<EnsforgeError.ReasonFields> {
  readonly code = "SIMULATION_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Use an RPC that supports `eth_simulateV1` with block overrides, such as a recent Geth, Reth or anvil."
  override get message(): string {
    return internal.withDetail("The node cannot simulate the plan", this.detail)
  }
}

/**
 * The reason behind a `ChainError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | RpcRequestFailed
  | RpcTimeout
  | RateLimited
  | LogRangeTooLarge
  | ContractReverted
  | TransactionReverted
  | TransactionReplaced
  | BundlePartiallyLanded
  | SafeExecutionFailed
  | ReceiptTimeout
  | NonceConflict
  | SimulationUnsupported

/**
 * A request to the chain failed. `isRetryable` says whether the same call can succeed again.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Retrying a timeout)
 *
 * ```ts import.meta.vitest
 * import { ChainError } from "@ensforge/sdk"
 *
 * const error = new ChainError.ChainError({ reason: new ChainError.RpcTimeout({ method: "eth_call" }) })
 *
 * error.isRetryable // => true
 * error.code // => "RPC_TIMEOUT"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ChainError extends Data.TaggedError("ChainError")<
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
    return internal.docsPath("ChainError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("ChainError", this.reason._tag)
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
 * Checks whether a value is a `ChainError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isChainError = (u: unknown): u is ChainError => Predicate.hasProperty(u, TypeId)
