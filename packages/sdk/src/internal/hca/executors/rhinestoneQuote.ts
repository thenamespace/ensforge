import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Arr from "effect/Array"
import { type Address, getAbiItem, isAddressEqual, slice, toFunctionSelector } from "viem"

import type * as HcaExecutor from "../../../HcaExecutor.ts"
import type * as Plan from "../../../Plan.ts"
import { routeFee } from "./rhinestoneRoute.ts"

const registerSelector = toFunctionSelector(getAbiItem({ abi: Abis.v2.ethRegistrar, name: "register" }))
const deployProxySelector = toFunctionSelector(getAbiItem({ abi: Abis.v2.verifiableFactory, name: "deployProxy" }))

/**
 * The gas a quote prices an execution at, from the ENS app's measured fills: the orchestrator cannot estimate a step
 * that depends on an earlier one, such as a registration's reveal. 450k, plus 300k to deploy the HCA, 800k per
 * registration and 1.07M per proxy deployment.
 *
 * @internal
 */
export const quoteGasLimit = (
  request: HcaExecutor.HcaExecutor.Request,
  v2: Deployments.V2 | undefined
): bigint => {
  const count = (to: Address | undefined, selector: string) =>
    BigInt(
      Arr.filter(request.calls, (call) =>
        to !== undefined && isAddressEqual(call.to, to) && call.data.length >= 10 &&
        slice(call.data, 0, 4) === selector)
        .length
    )
  const registers = count(v2?.contracts.ethRegistrar, registerSelector)
  const deploys = count(v2?.contracts.verifiableFactory, deployProxySelector)

  return BigInt(450_000) + (request.deployed ? BigInt(0) : BigInt(300_000)) + registers * BigInt(800_000)
    + deploys * BigInt(1_070_000)
}

/**
 * The fee of one execution from its quoted route: what it costs in the refund token, up to the signed cap, or nothing
 * when the route is sponsored or carries no refund.
 *
 * @internal
 */
export const quoteFees = (
  prepared: unknown,
  options: {
    readonly chainId: number
    readonly gasLimit: bigint
    readonly sponsored: boolean
    readonly feeToken: Address
  }
): ReadonlyArray<Plan.Fee> => {
  const fee = routeFee(prepared, options)
  if (options.sponsored || fee === undefined) {
    return [{ kind: "execution", token: options.feeToken, amount: BigInt(0), maximum: BigInt(0), sponsored: true }]
  }

  return [{
    kind: "execution",
    token: fee.refund.token,
    amount: fee.amount,
    maximum: fee.refund.amount,
    sponsored: false
  }]
}
