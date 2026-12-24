import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, hexToBigInt, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import { nonZero } from "../address.ts"
import { staleBy } from "../plan/earlier.ts"
import type { Context, Contribution, Inspection } from "./model.ts"

const none: Contribution = { parts: [], deploys: [], warnings: [], leftBehind: [], expectation: {} }

/**
 * The ENSv1 manager of a name being migrated: its registry owner, when that is not its holder. In grace the registrar
 * reports no holder, and the plan migrates the name to the signer that renews it, so the signer stands for the holder.
 *
 * @internal
 */
export const managerOf = ({ inGrace, loaded, status }: Inspection, signer: Address): Address | null => {
  if (!inGrace || status.route !== "unwrapped") return status.manager

  const registryOwner = nonZero(loaded.data.v1?.registryOwner)

  return registryOwner === null || isAddressEqual(registryOwner, signer) ? null : registryOwner
}

/**
 * M29: with `preserveManager`, the ENSv1 manager of an unwrapped name gets `setResolver` on the migrated name, granted
 * by its new holder once it moved (`manager`). The manager's record roles on a new resolver are granted at its
 * deployment (`resolverStep.ts`). A name migrating to another owner, or migrated by an interrupted run (the transfer
 * cleared the manager), warns `MANAGER_NOT_PRESERVED` instead.
 *
 * @internal
 */
export const planManager = (
  context: Context,
  inspection: Inspection,
  input: Migration.NameInput
): Effect.Effect<Contribution, EnsforgeError.EnsforgeError> => {
  const { status } = inspection
  const preserve = (typeof input === "string" ? undefined : input.preserveManager) ?? context.options.preserveManager
  const ethRegistry = context.reader.ens.deployment.v2?.contracts.ethRegistry
  if (preserve !== true || ethRegistry === undefined) return Effect.succeed(none)
  if (status.status === "migrated") {
    return Effect.succeed({
      ...none,
      warnings: [{
        code: "MANAGER_NOT_PRESERVED",
        message: `${status.name} is already on ENSv2, where its ENSv1 manager is no longer recorded; grant it roles `
          + "with `Role.grant` if it still needs them."
      }]
    })
  }

  if (inspection.loaded.planned.owner !== undefined) {
    return Effect.fail(
      staleBy(
        { ...context.reader, context: { ...context.reader.context, ensName: status.name } },
        `an earlier write of the same send changes the manager of ${status.name}, which the migration keeps; send that `
          + "one first"
      )
    )
  }

  const manager = managerOf(inspection, context.signer)
  const owner = context.options.owner ?? inspection.holder ?? context.signer
  if (manager === null) return Effect.succeed(none)
  if (!isAddressEqual(owner, context.signer)) {
    return Effect.succeed({
      ...none,
      warnings: [{
        code: "MANAGER_NOT_PRESERVED",
        message: `${status.name} goes to another owner, who grants its ENSv1 manager ${manager} \`setResolver\` if `
          + "wanted."
      }]
    })
  }

  return Effect.succeed({
    ...none,
    parts: [{
      kind: "manager",
      name: status.name,
      depth: inspection.depth,
      calls: [{
        to: ethRegistry,
        data: encodeFunctionData({
          abi: Abis.v2.permissionedRegistry,
          functionName: "grantRoles",
          args: [hexToBigInt(inspection.parts.labelhash), Roles.registry.setResolver, manager]
        }),
        value: BigInt(0)
      }],
      // The name's holder grants; a route's account holds no roles on it.
      ...(context.routed ? { from: "signer" as const } : {})
    }]
  })
}
