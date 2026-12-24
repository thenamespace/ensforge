import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import * as WalletError from "../../WalletError.ts"
import { requireAddress } from "../address.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { RegistrationContracts } from "./contracts.ts"
import { afterEarlierPayments } from "./planned.ts"

/**
 * The address of a payment token, USDC by default. It reads nothing, so its checks can join a batch.
 *
 * @internal
 */
export const paymentTokenAddress = (
  contracts: RegistrationContracts,
  input: Registration.PaymentToken | undefined,
  context: EnsforgeError.Context
): Result.Result<Address, InputError.InputError> => {
  const symbol = input ?? "usdc"
  if (symbol !== "usdc" && symbol !== "dai") return requireAddress(symbol, "paymentToken", context)

  const listed = symbol === "usdc" ? contracts.paymentTokens?.usdc : contracts.paymentTokens?.dai

  return listed === undefined
    ? Result.fail(
      new InputError.InputError({
        reason: new InputError.InvalidAddress({
          input: symbol,
          detail: `the deployment lists no ${symbol.toUpperCase()} address; pass the token's address`
        }),
        ...context
      })
    )
    : Result.succeed(listed)
}

/**
 * Fails with `PaymentTokenUnsupported` unless the oracle takes `token`.
 *
 * @internal
 */
export const requirePaymentToken = (
  reader: Reader,
  oracle: Address,
  token: Address
): Effect.Effect<void, EnsforgeError.EnsforgeError> =>
  readContract(reader, {
    address: oracle,
    abi: Abis.v2.standardRentPriceOracle,
    functionName: "isPaymentToken",
    args: [token]
  }).pipe(
    Effect.flatMap((accepted) =>
      accepted ? Effect.void : Effect.fail(
        new RegistrationError.RegistrationError({
          reason: new RegistrationError.PaymentTokenUnsupported({ token }),
          ...reader.context
        })
      )
    )
  )

/**
 * An ERC-20's symbol and decimals.
 *
 * @internal
 */
export const tokenInfo = (
  reader: Reader,
  token: Address
): Effect.Effect<Registration.TokenInfo, EnsforgeError.EnsforgeError> =>
  Effect.all({
    symbol: readContract(reader, { address: token, abi: Abis.shared.erc20, functionName: "symbol" }),
    decimals: readContract(reader, { address: token, abi: Abis.shared.erc20, functionName: "decimals" })
  }, { concurrency: "unbounded" }).pipe(Effect.map(({ decimals, symbol }) => ({ address: token, symbol, decimals })))

/**
 * The metadata of a token the oracle takes. Both reads share one batch, and a token the oracle refuses fails with
 * `PaymentTokenUnsupported` even when it is no ERC-20 at all.
 *
 * @internal
 */
export const acceptedTokenInfo = Effect.fnUntraced(function*(
  reader: Reader,
  oracle: Address,
  token: Address
): Effect.fn.Return<Registration.TokenInfo, EnsforgeError.EnsforgeError> {
  const { accepted, info } = yield* Effect.all({
    accepted: Effect.result(requirePaymentToken(reader, oracle, token)),
    info: Effect.result(tokenInfo(reader, token))
  }, { concurrency: "unbounded" })
  yield* Effect.fromResult(accepted)

  return yield* Effect.fromResult(info)
})

/**
 * The `approve` call that lets `spender` take `amount` of `token`.
 *
 * @internal
 */
export const approveCall = (token: Address, spender: Address, amount: bigint): Plan.Call => ({
  to: token,
  data: encodeFunctionData({ abi: Abis.shared.erc20, functionName: "approve", args: [spender, amount] }),
  value: BigInt(0)
})

/**
 * Checks that `payer` holds `required` (`amount` by default) of `token`, and returns the approval `spender` still
 * needs: none when the allowance covers `amount` (L1), else `amount` plus `headroom` (KL-22).
 *
 * **Details**
 *
 * - Checking up front turns token reverts, plain strings for USDC and DAI, into `InsufficientTokenBalance` before
 *   anything is sent.
 * - A route's payer (an HCA) is funded from the signer before it pays, so `funder`'s balance counts too.
 *
 * @internal
 */
export const paymentCalls = Effect.fnUntraced(function*(
  reader: Reader,
  options: {
    readonly payer: Address
    readonly token: Address
    readonly spender: Address
    readonly amount: bigint
    readonly headroom?: bigint | undefined
    readonly required?: bigint | undefined
    readonly funder?: Address | undefined
  }
): Effect.fn.Return<ReadonlyArray<Plan.Call>, EnsforgeError.EnsforgeError> {
  const required = options.required ?? options.amount
  const balanceOf = (account: Address) =>
    readContract(reader, { address: options.token, abi: Abis.shared.erc20, functionName: "balanceOf", args: [account] })
  const { allowance, funds, held } = yield* Effect.all({
    held: balanceOf(options.payer),
    funds: options.funder === undefined ? Effect.succeed(BigInt(0)) : balanceOf(options.funder),
    allowance: readContract(reader, {
      address: options.token,
      abi: Abis.shared.erc20,
      functionName: "allowance",
      args: [options.payer, options.spender]
    })
  }, { concurrency: "unbounded" })

  // The payments of the writes sent before this one come first.
  const left = afterEarlierPayments(reader, {
    payer: options.payer,
    token: options.token,
    spender: options.spender,
    balance: held + funds,
    allowance
  })
  const available = left.balance
  if (available < required) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.InsufficientTokenBalance({ token: options.token, required, available }),
      ...reader.context,
      account: options.payer
    })
  }
  if (left.allowance >= options.amount) return []

  return [approveCall(options.token, options.spender, options.amount + (options.headroom ?? BigInt(0)))]
})
