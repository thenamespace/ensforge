import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { implementationOf } from "../rpc/implementation.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Whether an ENSv2 registry checks the `renew` role at its root only, so `renew` held on a name's token renews nothing.
 *
 * **Details**
 *
 * contracts-v2 #505 made `renew` root-only, on deployments with the `userRegistryRootRenewal` capability. A registry
 * proxy on an earlier implementation than the deployment's latest UserRegistry and WrapperRegistry ones still accepts
 * `renew` on the name (KL-23). Registries that are no proxy, such as the `.eth` registry, count as root-only, the
 * stricter answer. The answer is read at plan time: a proxy upgraded before the send changes it, which simulation
 * still catches.
 *
 * @internal
 */
export const rootOnlyRenewal = (
  reader: Reader,
  registry: Address
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> => {
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined || !v2.capabilities.userRegistryRootRenewal) return Effect.succeed(false)

  return Effect.map(
    implementationOf(reader, registry),
    (implementation) =>
      implementation === null || isAddressEqual(implementation, v2.implementations.userRegistry)
      || isAddressEqual(implementation, v2.implementations.wrapperRegistry)
  )
}
