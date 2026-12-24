import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import { type Address, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"
import type { Grant } from "../grants.ts"
import { decodeCall } from "../plan/decodeCall.ts"
import { earlierCalls } from "../plan/earlier.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The root roles the UserRegistry at `registry` starts with, when `deployer` deploys it in an earlier plan of the send.
 * It has no code to read them from until that lands.
 *
 * @internal
 */
export const plannedRootGrants = (
  reader: Reader,
  v2: Deployments.V2,
  options: { readonly registry: Address; readonly deployer: Address }
): Option.Option<ReadonlyArray<Grant>> => {
  const factory = v2.verifiableFactories.userRegistries

  return Arr.findFirst(earlierCalls(reader), (call) => {
    if (!isAddressEqual(call.to, factory.address)) return Option.none()

    return Option.flatMap(decodeCall(Abis.v2.verifiableFactory, call.data), (deploy) => {
      if (deploy.functionName !== "deployProxy") return Option.none()

      const [, salt, initialization] = deploy.args
      const address = VerifiableProxy.predictAddress({ factory, deployer: options.deployer, salt })
      if (!isAddressEqual(address, options.registry)) return Option.none()

      return Option.flatMap(
        decodeCall(Abis.v2.userRegistry, initialization),
        (initialize) => initialize.functionName === "initialize" ? Option.some(initialize.args[0]) : Option.none()
      )
    })
  })
}

/**
 * Whether `call` grants or revokes roles on the token `tokenId` of `registry`, under any version of its id.
 *
 * @internal
 */
export const changesRoles = ({ data, to }: Plan.Call, registry: Address, tokenId: bigint): boolean =>
  isAddressEqual(to, registry) && Option.exists(
    decodeCall(Abis.v2.permissionedRegistry, data),
    (call) =>
      (call.functionName === "grantRoles" || call.functionName === "revokeRoles")
      && call.args[0] >> BigInt(32) === tokenId >> BigInt(32)
  )

/**
 * The URI renderer an earlier plan of the send gives `registry`, or `undefined` when none sets its URI.
 *
 * @internal
 */
export const plannedRenderer = (reader: Reader, registry: Address): Address | undefined =>
  Option.getOrUndefined(Arr.last(Arr.getSomes(
    Arr.map(earlierCalls(reader), ({ data, to }) =>
      isAddressEqual(to, registry)
        ? Option.flatMap(
          decodeCall(Abis.v2.userRegistry, data),
          (call) => call.functionName === "setURI" ? Option.some(call.args[1]) : Option.none()
        )
        : Option.none())
  )))
