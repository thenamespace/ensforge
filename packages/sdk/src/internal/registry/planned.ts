import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, decodeFunctionData, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import type { Grant } from "../grants.ts"

const decode = <const A extends Parameters<typeof decodeFunctionData>[0]["abi"]>(abi: A, data: Plan.Call["data"]) =>
  Result.getSuccess(Result.try(() => decodeFunctionData({ abi, data })))

// The registry reads the low 32 bits of an id as the token's version: every version names the same label.
const labelBits = (id: bigint): bigint => id >> BigInt(32)

/**
 * The subregistry `earlier` plans leave the token `tokenId` of `parentRegistry` with (the zero address when they detach
 * it), or `None` when they do not change it. Writes sent together are each planned against the chain as it is now, so a
 * write that needs a name's subregistry asks this before it trusts what it read.
 *
 * @internal
 */
export const plannedSubregistry = (
  earlier: ReadonlyArray<Plan.Plan>,
  parentRegistry: Address,
  tokenId: bigint
): Option.Option<Address> =>
  Arr.last(Arr.getSomes(
    Arr.flatMap(earlier, (plan) => plan.calls).map((call) => {
      if (!isAddressEqual(call.to, parentRegistry)) return Option.none()

      return Option.flatMap(
        decode(Abis.v2.permissionedRegistry, call.data),
        (decoded) =>
          decoded.functionName === "setSubregistry" && labelBits(decoded.args[0]) === labelBits(tokenId)
            ? Option.some(decoded.args[1])
            : Option.none()
      )
    })
  ))

/**
 * The root roles the UserRegistry at `registry` starts with, when `deployer` deploys it in one of the `earlier` plans.
 * It has no code to read them from until those land.
 *
 * @internal
 */
export const plannedRootGrants = (
  earlier: ReadonlyArray<Plan.Plan>,
  v2: Deployments.V2,
  options: { readonly registry: Address; readonly deployer: Address }
): Option.Option<ReadonlyArray<Grant>> => {
  const factory = v2.verifiableFactories.userRegistries

  return Arr.findFirst(Arr.flatMap(earlier, (plan) => plan.calls), (call) => {
    if (!isAddressEqual(call.to, factory.address)) return Option.none()

    return Option.flatMap(decode(Abis.v2.verifiableFactory, call.data), (deploy) => {
      if (deploy.functionName !== "deployProxy") return Option.none()

      const [, salt, initialization] = deploy.args
      const address = VerifiableProxy.predictAddress({ factory, deployer: options.deployer, salt })
      if (!isAddressEqual(address, options.registry)) return Option.none()

      return Option.flatMap(
        decode(Abis.v2.userRegistry, initialization),
        (initialize) => initialize.functionName === "initialize" ? Option.some(initialize.args[0]) : Option.none()
      )
    })
  })
}
