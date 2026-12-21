/**
 * Failures from the wallet or account that signs: none configured, the user's refusal, the wrong chain, or too little balance.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/WalletError" as const

/**
 * A write has no account to send from.
 *
 * **Details**
 *
 * Code `WALLET_NOT_CONFIGURED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class WalletNotConfigured extends Data.TaggedError("WalletNotConfigured")<EnsforgeError.ReasonFields> {
  readonly code = "WALLET_NOT_CONFIGURED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass `wallet` or `account` to the client, or `account` to the call."
  override get message(): string {
    return internal.withDetail("This call needs a wallet or an account", this.detail)
  }
}

/**
 * The wallet answered EIP-1193 error 4001.
 *
 * **Details**
 *
 * Code `USER_REJECTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class UserRejected extends Data.TaggedError("UserRejected")<EnsforgeError.ReasonFields> {
  readonly code = "USER_REJECTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Ask the user to approve the request in their wallet."
  override get message(): string {
    return internal.withDetail("The user rejected the request in their wallet", this.detail)
  }
}

/**
 * The wallet is on another chain than the call needs, and did not switch.
 *
 * **Details**
 *
 * Code `CHAIN_MISMATCH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ChainMismatch extends Data.TaggedError("ChainMismatch")<
  EnsforgeError.ReasonFields & {
    readonly expectedChainId?: number | undefined
    readonly actualChainId?: number | undefined
  }
> {
  readonly code = "CHAIN_MISMATCH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Switch the wallet's network, then retry."
  override get message(): string {
    const expected = this.expectedChainId === undefined ? "" : `, expected ${this.expectedChainId}`
    const actual = this.actualChainId === undefined ? "another chain" : `chain ${this.actualChainId}`

    return internal.withDetail(`The wallet is on ${actual}${expected}`, this.detail)
  }
}

/**
 * The call needs an account, and neither the call, the client nor the wallet gives one.
 *
 * **Details**
 *
 * Code `ACCOUNT_NOT_FOUND`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class AccountNotFound extends Data.TaggedError("AccountNotFound")<EnsforgeError.ReasonFields> {
  readonly code = "ACCOUNT_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Connect an account, or pass `account` to the call."
  override get message(): string {
    return internal.withDetail("The wallet has no account to sign with", this.detail)
  }
}

/**
 * The account cannot pay for the value and gas.
 *
 * **Details**
 *
 * Code `INSUFFICIENT_ETH`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InsufficientEth extends Data.TaggedError("InsufficientEth")<
  EnsforgeError.ReasonFields & { readonly required?: bigint | undefined; readonly available?: bigint | undefined }
> {
  readonly code = "INSUFFICIENT_ETH"
  readonly isRetryable: boolean = false
  readonly hint: string = "Fund the account, then retry."
  override get message(): string {
    return internal.withDetail("The account does not have enough ETH", this.detail)
  }
}

/**
 * The ERC-20 balance is below the price.
 *
 * **Details**
 *
 * Code `INSUFFICIENT_TOKEN_BALANCE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InsufficientTokenBalance extends Data.TaggedError("InsufficientTokenBalance")<
  EnsforgeError.ReasonFields & {
    readonly token?: Address | undefined
    readonly required?: bigint | undefined
    readonly available?: bigint | undefined
  }
> {
  readonly code = "INSUFFICIENT_TOKEN_BALANCE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Fund the account with the token, then retry."
  override get message(): string {
    return internal.withDetail("The account does not have enough of the payment token", this.detail)
  }
}

/**
 * The ERC-20 allowance for the spender is below the price.
 *
 * **Details**
 *
 * Code `INSUFFICIENT_ALLOWANCE`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InsufficientAllowance extends Data.TaggedError("InsufficientAllowance")<
  EnsforgeError.ReasonFields & {
    readonly token?: Address | undefined
    readonly required?: bigint | undefined
    readonly available?: bigint | undefined
  }
> {
  readonly code = "INSUFFICIENT_ALLOWANCE"
  readonly isRetryable: boolean = false
  readonly hint: string = "Approve the registrar to spend the token first; registration plans include the step."
  override get message(): string {
    return internal.withDetail("The payment token allowance is too low", this.detail)
  }
}

/**
 * The wallet lacks EIP-5792 atomic batches, which `mode: "batch"` and a plan step that must land as one batch need.
 *
 * **Details**
 *
 * Code `WALLET_BATCH_UNSUPPORTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class WalletBatchUnsupported extends Data.TaggedError("WalletBatchUnsupported")<EnsforgeError.ReasonFields> {
  readonly code = "WALLET_BATCH_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Use `mode: \"auto\"` or `mode: \"sequential\"`; a step that must land as one batch needs a wallet with atomic batches, or a route."
  override get message(): string {
    return internal.withDetail("The wallet cannot send calls as one batch", this.detail)
  }
}

/**
 * The signer is a contract account, such as a Safe, and an off-chain step (ERC-7884) needs a signature the
 * resolver's gateway can recover.
 *
 * **Details**
 *
 * Code `OFFCHAIN_SIGNER_UNSUPPORTED`. ERC-7884 gateways recover the signer of the EIP-712 message with `ecrecover`
 * and never ask the account (ERC-1271), so a contract account's signature never recovers to it. The send fails
 * before anything is signed or sent. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class OffchainSignerUnsupported extends Data.TaggedError("OffchainSignerUnsupported")<
  EnsforgeError.ReasonFields
> {
  readonly code = "OFFCHAIN_SIGNER_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Write these records from an account with a private key (an EOA) that the gateway knows as the name's owner, or point the name at an on-chain resolver."
  override get message(): string {
    return internal.withDetail("The resolver's gateway does not accept signatures from contract accounts", this.detail)
  }
}

/**
 * The reason behind a `WalletError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | WalletNotConfigured
  | UserRejected
  | ChainMismatch
  | AccountNotFound
  | InsufficientEth
  | InsufficientTokenBalance
  | InsufficientAllowance
  | WalletBatchUnsupported
  | OffchainSignerUnsupported

/**
 * The wallet could not sign or pay for the call. Connect a wallet, switch its chain, fund it, or ask the user again.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Recognising a refusal)
 *
 * ```ts import.meta.vitest
 * import { WalletError } from "@ensforge/sdk"
 *
 * const error = new WalletError.WalletError({ reason: new WalletError.UserRejected({}) })
 *
 * error.code // => "USER_REJECTED"
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class WalletError extends Data.TaggedError("WalletError")<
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
    return internal.docsPath("WalletError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("WalletError", this.reason._tag)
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
 * Checks whether a value is a `WalletError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isWalletError = (u: unknown): u is WalletError => Predicate.hasProperty(u, TypeId)
