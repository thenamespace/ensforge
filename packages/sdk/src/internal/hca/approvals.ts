import * as Abis from "@ensforge/contracts/Abis"
import * as Result from "effect/Result"
import {
  type Abi,
  type Address,
  decodeFunctionData,
  encodeFunctionData,
  hexToBigInt,
  isAddressEqual,
  labelhash
} from "viem"

import type * as Plan from "../../Plan.ts"

/**
 * The approvals the owner gives in the route's setup step so the HCA's calls can move the owner's name tokens.
 *
 * @internal
 */
export interface Approvals {
  readonly calls: ReadonlyArray<Plan.Call>
  /** Whether the HCA becomes the owner's NameWrapper operator, which outlives the write (`HCA_WRAPPER_APPROVAL`). */
  readonly wrapper: boolean
  /**
   * MigrationHelper's NameWrapper approval, when the HCA migrates wrapped names through it: added only when missing,
   * and revoked once the names moved (`hca-cleanup`).
   */
  readonly helperOperator: Plan.Call | undefined
}

const decode = <const abi extends Abi>(abi: abi, call: Plan.Call) =>
  Result.getSuccess(Result.try(() => decodeFunctionData({ abi, data: call.data })))

const setApprovalForAll = (nameWrapper: Address, operator: Address, approved: boolean): Plan.Call => ({
  to: nameWrapper,
  data: encodeFunctionData({ abi: Abis.v1.nameWrapper, functionName: "setApprovalForAll", args: [operator, approved] }),
  value: BigInt(0)
})

/**
 * The approvals `calls`, which the HCA runs, need from `owner`: to the HCA, when it transfers the owner's tokens
 * itself, the `.eth` registrar token per id (cleared by the transfer) and the NameWrapper for all (left in place);
 * to MigrationHelper, when the HCA migrates through it.
 *
 * @internal
 */
export const tokenApprovals = (
  calls: ReadonlyArray<Plan.Call>,
  options: {
    readonly owner: Address
    readonly hca: Address
    readonly baseRegistrar: Address | undefined
    readonly nameWrapper: Address | undefined
    readonly migrationHelper: Address | undefined
  }
): Approvals => {
  const { baseRegistrar, hca, migrationHelper, nameWrapper, owner } = options
  const approvals: Array<Plan.Call> = []
  let wrapper = false
  let helperOperator: Plan.Call | undefined

  for (const call of calls) {
    if (migrationHelper !== undefined && isAddressEqual(call.to, migrationHelper)) {
      const decoded = decode(Abis.v2.migrationHelper, call)
      if (decoded._tag === "None" || decoded.value.functionName !== "migrate") continue

      const [unwrapped, unlocked, locked, children] = decoded.value.args
      if (baseRegistrar !== undefined) {
        for (const name of unwrapped) {
          approvals.push({
            to: baseRegistrar,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "approve",
              args: [migrationHelper, hexToBigInt(labelhash(name.label))]
            }),
            value: BigInt(0)
          })
        }
      }
      const wrapped = unlocked.length + locked.length + children.length
      if (nameWrapper !== undefined && wrapped > 0 && helperOperator === undefined) {
        helperOperator = setApprovalForAll(nameWrapper, migrationHelper, true)
      }
      continue
    }

    if (baseRegistrar !== undefined && isAddressEqual(call.to, baseRegistrar)) {
      const decoded = decode(Abis.v1.baseRegistrar, call)
      if (
        decoded._tag === "Some" &&
        (decoded.value.functionName === "safeTransferFrom" || decoded.value.functionName === "transferFrom") &&
        isAddressEqual(decoded.value.args[0], owner)
      ) {
        approvals.push({
          to: baseRegistrar,
          data: encodeFunctionData({
            abi: Abis.v1.baseRegistrar,
            functionName: "approve",
            args: [hca, decoded.value.args[2]]
          }),
          value: BigInt(0)
        })
      }
      continue
    }

    if (nameWrapper !== undefined && !wrapper && isAddressEqual(call.to, nameWrapper)) {
      const decoded = decode(Abis.v1.nameWrapper, call)
      if (
        decoded._tag === "Some" &&
        (decoded.value.functionName === "safeTransferFrom" || decoded.value.functionName === "safeBatchTransferFrom") &&
        isAddressEqual(decoded.value.args[0], owner)
      ) {
        wrapper = true
        approvals.push(setApprovalForAll(nameWrapper, hca, true))
      }
    }
  }

  return { calls: approvals, wrapper, helperOperator }
}

/**
 * Revokes MigrationHelper's NameWrapper approval the setup step added.
 *
 * @internal
 */
export const revokeHelperOperator = (nameWrapper: Address, migrationHelper: Address): Plan.Call =>
  setApprovalForAll(nameWrapper, migrationHelper, false)
