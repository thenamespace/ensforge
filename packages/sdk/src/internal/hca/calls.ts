import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as BigInteger from "effect/BigInt"
import * as Result from "effect/Result"
import { type Address, decodeFunctionData, encodeFunctionData, isAddressEqual } from "viem"

import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type { HcaContracts } from "./deployment.ts"

/**
 * One `executeByOwner` call running `calls` from the HCA, in batch call mode only: the HCA never delegatecalls (Z06).
 * The HCA pays the calls' value: `balance` is the ETH it has for them, and the owner sends what it lacks along.
 *
 * @internal
 */
export const executeByOwnerCall = (
  hca: Address,
  calls: ReadonlyArray<Plan.Call>,
  balance: bigint
): Plan.Call => ({
  to: hca,
  data: encodeFunctionData({
    abi: Abis.v2.standaloneSingleOwnerHca,
    functionName: "executeByOwner",
    args: [Arr.map(calls, (call) => ({ target: call.to, value: call.value, callData: call.data }))]
  }),
  value: BigInteger.max(BigInt(0), valueOf(calls) - balance)
})

/**
 * The ETH `calls` send.
 *
 * @internal
 */
export const valueOf = (calls: ReadonlyArray<Plan.Call>): bigint =>
  Arr.reduce(calls, BigInt(0), (total, call) => total + call.value)

/**
 * `StandaloneHCAFactory.deploy(owner, implementation, 0)`: deploys `owner`'s HCA, or returns it when it exists.
 *
 * @internal
 */
export const deployCall = (contracts: HcaContracts, owner: Address): Plan.Call => ({
  to: contracts.factory,
  data: encodeFunctionData({
    abi: Abis.v2.standaloneHcaFactory,
    functionName: "deploy",
    args: [owner, contracts.implementation, BigInt(0)]
  }),
  value: BigInt(0)
})

/**
 * The calls inside an `executeByOwner` call, or `InvalidArgument` for any other call.
 *
 * @internal
 */
export const innerCalls = (call: Plan.Call): Result.Result<ReadonlyArray<Plan.Call>, InputError.InputError> => {
  const invalid = (cause?: unknown) =>
    new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "call",
        input: call.data,
        detail: "not an HCA `executeByOwner` call",
        cause
      })
    })

  return Result.flatMap(
    Result.try({
      try: () => decodeFunctionData({ abi: Abis.v2.standaloneSingleOwnerHca, data: call.data }),
      catch: invalid
    }),
    (decoded) =>
      decoded.functionName === "executeByOwner"
        ? Result.succeed(Arr.map(decoded.args[0], (execution) => ({
          to: execution.target,
          data: execution.callData,
          value: execution.value
        })))
        : Result.fail(invalid())
  )
}

/**
 * The ETH the HCA has once `calls` ran after `balance` was read: what they send it, less what `executeByOwner` calls
 * among them spend.
 *
 * @internal
 */
export const balanceAfter = (hca: Address, calls: ReadonlyArray<Plan.Call>, balance: bigint): bigint =>
  Arr.reduce(calls, balance, (left, call) =>
    isAddressEqual(call.to, hca)
      ? left + call.value - Result.match(innerCalls(call), { onFailure: () => BigInt(0), onSuccess: valueOf })
      : left)
