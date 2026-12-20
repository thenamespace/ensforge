import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import { type Address, decodeFunctionData, encodeFunctionData } from "viem"

import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type { HcaContracts } from "./deployment.ts"

/**
 * One `executeByOwner` call running `calls` from the HCA, in batch call mode only: the HCA never delegatecalls (Z06).
 * Its value is the calls' total, which the owner sends along; a route whose HCA pays from its balance sets `0n`.
 *
 * @internal
 */
export const executeByOwnerCall = (hca: Address, calls: ReadonlyArray<Plan.Call>): Plan.Call => ({
  to: hca,
  data: encodeFunctionData({
    abi: Abis.v2.standaloneSingleOwnerHca,
    functionName: "executeByOwner",
    args: [Arr.map(calls, (call) => ({ target: call.to, value: call.value, callData: call.data }))]
  }),
  value: Arr.reduce(calls, BigInt(0), (total, call) => total + call.value)
})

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
