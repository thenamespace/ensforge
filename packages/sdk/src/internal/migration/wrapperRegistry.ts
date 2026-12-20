import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { load } from "../name/load.ts"
import { type Parts, partsOf } from "../name/parts.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The address of the WrapperRegistry a locked name's migration deploys, salted with the name's node. A `.eth`
 * second-level name's comes from the LockedMigrationController, a locked child's from the WrapperRegistry holding it
 * (`holding`). Each deployer has its own VerifiableFactory in the deployment's metadata (D11.5): on mainnet neither is
 * the factory user registries come from.
 *
 * @internal
 */
export const predictWrapperRegistry = (
  reader: Reader,
  parts: Parts,
  holding: Address
): Effect.Effect<Address | undefined, EnsforgeError.EnsforgeError> => {
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) return Effect.undefined

  const deployer = parts.isEth2ld ? v2.migration.lockedMigrationController : holding
  const factory = parts.isEth2ld
    ? v2.verifiableFactories.lockedMigrationController
    : v2.verifiableFactories.wrapperRegistry

  return readContract(reader, {
    address: factory,
    abi: Abis.v2.verifiableFactory,
    functionName: "predictProxyAddress",
    args: [deployer, hexToBigInt(parts.node)]
  })
}

/**
 * M28: whether `registry` is the WrapperRegistry the migration of the locked `parent` created: the proxy its deployer
 * made with the parent's node as salt, which the parent's ENSv2 entry points at and which wraps the parent's node. A
 * locked child's transfer into it cannot be undone, so no other registry will do.
 *
 * @internal
 */
export const isCertifiedWrapperRegistry = Effect.fnUntraced(function*(
  reader: Reader,
  parent: string,
  registry: Address
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const parts = partsOf(parent)
  const loaded = yield* load(reader, parts)
  const holding = loaded.data.v2?.registry
  if (holding === undefined) return false

  const predicted = yield* predictWrapperRegistry(reader, parts, holding)
  if (predicted === undefined || !isAddressEqual(predicted, registry)) return false

  const wrapped = yield* readContractOrUndefined(reader, {
    address: registry,
    abi: Abis.v2.wrapperRegistry,
    functionName: "getWrappedNode"
  })

  return loaded.data.v2?.subregistry !== undefined && isAddressEqual(loaded.data.v2.subregistry, registry)
    && wrapped === parts.node
})
