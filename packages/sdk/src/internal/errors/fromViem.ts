import * as Predicate from "effect/Predicate"
import { type Address, type Hex, isAddress, isHex } from "viem"

import * as ChainError from "../../ChainError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import * as WalletError from "../../WalletError.ts"
import { isEnsforgeError } from "./ensforgeError.ts"
import { causes, field, findCause, isNamed } from "./foreign.ts"
import { redactUrl } from "./redact.ts"
import { fromRevert } from "./revert.ts"
import type { ContractKind } from "./revertMap.ts"

const named = (error: unknown, ...names: ReadonlyArray<string>) => findCause(error, (cause) => isNamed(cause, names))
const hasCode = (error: unknown, code: number) =>
  findCause(error, (cause) => field(cause, "code", Predicate.isNumber) === code) !== undefined
const isAddressValue = (u: unknown): u is Address => Predicate.isString(u) && isAddress(u, { strict: false })
const urlOf = (cause: unknown) => {
  const url = field(cause, "url", Predicate.isString)

  return url === undefined ? undefined : redactUrl(url)
}

const fromWallet = (error: unknown, context: EnsforgeError.Context): EnsforgeError.EnsforgeError | undefined => {
  const wallet = (reason: WalletError.Reason) => new WalletError.WalletError({ reason, ...context })

  if (named(error, "UserRejectedRequestError") !== undefined || hasCode(error, 4001)) {
    return wallet(new WalletError.UserRejected({ cause: error }))
  }
  if (named(error, "InsufficientFundsError") !== undefined) {
    return wallet(new WalletError.InsufficientEth({ cause: error }))
  }
  if (named(error, "ChainMismatchError") !== undefined) {
    return wallet(new WalletError.ChainMismatch({ expectedChainId: context.chainId, cause: error }))
  }
  // viem's `AccountNotFoundError` means no account was passed and the client has none.
  if (named(error, "AccountNotFoundError") !== undefined) {
    return wallet(new WalletError.WalletNotConfigured({ cause: error }))
  }
  if (named(error, "UnsupportedNonOptionalCapabilityError") !== undefined) {
    return wallet(new WalletError.WalletBatchUnsupported({ cause: error }))
  }
  if (named(error, "NonceTooLowError", "NonceTooHighError") !== undefined) {
    return new ChainError.ChainError({ reason: new ChainError.NonceConflict({ cause: error }), ...context })
  }
  if (named(error, "WaitForTransactionReceiptTimeoutError", "WaitForCallsStatusTimeoutError") !== undefined) {
    return new ChainError.ChainError({ reason: new ChainError.ReceiptTimeout({ cause: error }), ...context })
  }

  return undefined
}

const fromContract = (
  error: unknown,
  contractKind: ContractKind | undefined,
  context: EnsforgeError.Context
): EnsforgeError.EnsforgeError | undefined => {
  const where = { contract: context.contract, functionName: context.functionName, contractKind, cause: error }

  const reverted = named(error, "ContractFunctionRevertedError")
  if (reverted !== undefined) {
    const decoded = Predicate.hasProperty(reverted, "data") ? reverted.data : undefined

    return fromRevert(
      {
        errorName: field(decoded, "errorName", Predicate.isString),
        args: field(decoded, "args", Array.isArray),
        data: field(reverted, "raw", isHex)
      },
      where,
      context
    )
  }

  // `eth_call` reverts arrive as a `RawContractError`, or as JSON-RPC code 3 with the revert data on the RPC error.
  const raw = named(error, "RawContractError")
  const rawData = field(raw, "data", isHex) ?? field(field(raw, "data", Predicate.isObject), "data", isHex)
  if (rawData !== undefined) return fromRevert({ data: rawData }, where, context)

  if (named(error, "ExecutionRevertedError") !== undefined || hasCode(error, 3)) {
    let data: Hex | undefined
    for (const cause of causes(error)) {
      const candidate = field(cause, "data", isHex)
      if (candidate !== undefined && candidate.length > 2) {
        data = candidate
        break
      }
    }

    return fromRevert({ data }, where, context)
  }

  if (named(error, "ContractFunctionZeroDataError") !== undefined) {
    return new ConfigError.ConfigError({
      reason: new ConfigError.ContractNotDeployed({ address: context.contract, cause: error }),
      ...context
    })
  }

  return undefined
}

const fromGateway = (error: unknown, context: EnsforgeError.Context): EnsforgeError.EnsforgeError | undefined => {
  const gateway = (reason: GatewayError.Reason) => new GatewayError.GatewayError({ reason, ...context })

  const mismatch = named(error, "OffchainLookupSenderMismatchError")
  if (mismatch !== undefined) {
    return gateway(
      new GatewayError.OffchainLookupInvalid({ sender: field(mismatch, "sender", isAddressValue), cause: error })
    )
  }
  if (named(error, "OffchainLookupResponseMalformedError") !== undefined) {
    return gateway(new GatewayError.GatewayResponseInvalid({ cause: error }))
  }
  if (named(error, "OffchainLookupError") !== undefined) {
    const http = named(error, "HttpRequestError")

    return gateway(
      new GatewayError.GatewayRequestFailed({
        url: urlOf(http),
        status: field(http, "status", Predicate.isNumber),
        cause: error
      })
    )
  }

  return undefined
}

const fromTransport = (error: unknown, context: EnsforgeError.Context): EnsforgeError.EnsforgeError => {
  const chain = (reason: ChainError.Reason) => new ChainError.ChainError({ reason, ...context })
  const http = named(error, "HttpRequestError")
  const status = field(http, "status", Predicate.isNumber)

  if (
    status === 429 || hasCode(error, 429) || named(error, "LimitExceededRpcError") !== undefined ||
    hasCode(error, -32005)
  ) {
    return chain(new ChainError.RateLimited({ url: urlOf(http), cause: error }))
  }
  if (named(error, "TimeoutError") !== undefined) {
    return chain(new ChainError.RpcTimeout({ url: urlOf(named(error, "TimeoutError")), cause: error }))
  }

  const request = named(error, "HttpRequestError", "RpcRequestError", "WebSocketRequestError", "SocketClosedError")

  return chain(new ChainError.RpcRequestFailed({ url: urlOf(request), status, cause: error }))
}

/**
 * Whether a failed call reverted, as opposed to failing to reach the chain or finding no contract.
 *
 * @internal
 */
export const isRevert = (error: unknown): boolean =>
  named(error, "ContractFunctionRevertedError", "RawContractError", "ExecutionRevertedError") !== undefined
  || hasCode(error, 3)

/**
 * Translates a viem or ox error into an ensforge error, matching viem's error names along the cause chain so any
 * copy of viem works. Contract reverts are decoded against every ENS contract error. A failure ensforge does not
 * recognise is an RPC failure, with the original as its cause. ensforge errors pass through unchanged.
 *
 * @internal
 */
export const fromViem = (
  error: unknown,
  context: EnsforgeError.Context,
  contractKind?: ContractKind | undefined
): EnsforgeError.EnsforgeError => {
  if (isEnsforgeError(error)) return error

  // viem names the contract call on `ContractFunctionExecutionError`.
  const execution = named(error, "ContractFunctionExecutionError")
  const located = execution === undefined ? context : {
    ...context,
    contract: context.contract ?? field(execution, "contractAddress", isAddressValue),
    functionName: context.functionName ?? field(execution, "functionName", Predicate.isString)
  }

  return fromWallet(error, located) ?? fromContract(error, contractKind, located) ?? fromGateway(error, located)
    ?? fromTransport(error, located)
}
