import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import { type Address, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import { sameAddress } from "../address.ts"
import { decodeCall } from "../plan/decodeCall.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * One name's renewal in a plan: who renews it, and by how many seconds.
 *
 * @internal
 */
export interface Renewal {
  readonly renewer: Address
  readonly label: string
  readonly duration: bigint
}

/**
 * The renewals a plan's calls make.
 *
 * @internal
 */
export const renewalsOf = (plan: Plan.Plan): ReadonlyArray<Renewal> =>
  Arr.flatMap(plan.calls, ({ data, to }) =>
    Option.match(decodeCall(Abis.v2.ethRegistrar, data), {
      onNone: () => [],
      onSome: (call) =>
        Arr.map(
          call.functionName === "renew" ? [call.args[0]] : call.functionName === "renewBatch" ? call.args[0] : [],
          ({ duration, label }) => ({ renewer: to, label, duration })
        )
    }))

/**
 * How many seconds the earlier plans of the send add to a name through `renewer`.
 *
 * @internal
 */
export const renewedEarlier = (reader: Reader, renewer: Address, label: string): bigint =>
  Arr.reduce(
    Arr.filter(
      Arr.flatMap(reader.earlier, renewalsOf),
      (renewal) => renewal.label === label && isAddressEqual(renewal.renewer, renewer)
    ),
    BigInt(0),
    (total, { duration }) => total + duration
  )

/**
 * What the earlier plans of the send leave of an ERC-20 balance and allowance read now: each spends the `balance` it
 * requires, from the allowance of every spender it calls, and an `approve` starts the allowance over.
 *
 * @internal
 */
export const afterEarlierPayments = (
  reader: Reader,
  options: {
    readonly payer: Address
    readonly token: Address
    readonly spender: Address
    readonly balance: bigint
    readonly allowance: bigint
  }
): { readonly balance: bigint; readonly allowance: bigint } =>
  Arr.reduce(reader.earlier, { balance: options.balance, allowance: options.allowance }, (left, plan) => {
    const spent = Arr.reduce(
      Arr.filter(
        plan.requirements,
        (requirement) =>
          requirement.kind === "balance" && sameAddress(requirement.token, options.token)
          && sameAddress(requirement.account ?? plan.account, options.payer)
      ),
      BigInt(0),
      (total, { amount }) => total + amount
    )
    if (spent === BigInt(0)) return left

    const approved = Arr.reduce(plan.calls, left.allowance, (allowance, { data, to }) => {
      if (!isAddressEqual(to, options.token)) return allowance

      return Option.match(decodeCall(Abis.shared.erc20, data), {
        onNone: () => allowance,
        onSome: (call) =>
          call.functionName === "approve" && isAddressEqual(call.args[0], options.spender) ? call.args[1] : allowance
      })
    })
    const allowance = Arr.some(plan.calls, ({ to }) => isAddressEqual(to, options.spender))
      ? approved - spent
      : approved

    return {
      balance: left.balance > spent ? left.balance - spent : BigInt(0),
      allowance: allowance > BigInt(0) ? allowance : BigInt(0)
    }
  })
