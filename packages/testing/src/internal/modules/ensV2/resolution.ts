import * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import type { ensV1 } from "../ensV1/module.ts"
import { build, type Network } from "./builds.ts"

/**
 * The migration helper, the universal helper, and the Universal Resolver as mainnet chains it: the public proxy,
 * administered by the owner, points at the managed proxy, which points at the ENSv2 implementation. Both proxies
 * start on ENSv1's Universal Resolver.
 */
export const deployResolution = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  contracts: {
    readonly network: Network
    readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer>
    readonly rootRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly unlockedMigrationController: ContractRef.ContractRef<typeof Abis.v2.unlockedMigrationController>
    readonly lockedMigrationController: ContractRef.ContractRef<typeof Abis.v2.lockedMigrationController>
    readonly standaloneFactory: ContractRef.ContractRef<typeof Abis.v2.standaloneHcaFactory>
    readonly v1: SetupModule.Outputs<[typeof ensV1.ref]>["ensV1"]
  }
) {
  const { contractNamer, network, rootRegistry, v1 } = contracts
  const gateways = v1.batchGatewayProvider.address
  const owner = { account: Accounts.owner }

  const migrationHelper = yield* Artifact.deploy(ctx, {
    label: "v2.migrationHelper",
    name: build(network, "v2/MigrationHelper"),
    abi: Abis.v2.migrationHelper,
    args: [
      rootRegistry.address,
      contracts.unlockedMigrationController.address,
      contracts.lockedMigrationController.address,
      contracts.standaloneFactory.address,
      contractNamer.address
    ]
  })
  const universalHelper = yield* Artifact.deploy(ctx, {
    label: "v2.universalHelper",
    name: build(network, "v2/UniversalHelper"),
    abi: Abis.v2.universalHelper,
    args: [rootRegistry.address, contractNamer.address]
  })

  const universalResolverImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.universalResolverImplementation",
    name: build(network, "v2/UniversalResolverV2"),
    abi: Abis.v2.universalResolver,
    args: [rootRegistry.address, gateways, contractNamer.address]
  })
  const universalResolverV1 = yield* Artifact.deploy(ctx, {
    label: "v2.universalResolverV1",
    name: build(network, "v2/UniversalResolverV1"),
    abi: Abis.v2.universalResolverV1,
    args: [Accounts.owner.address, v1.registry.address, gateways]
  })
  const universalResolver = yield* Artifact.deploy(ctx, {
    label: "v2.universalResolver",
    name: build(network, "v2/UpgradableUniversalResolverProxy"),
    abi: Abis.v2.universalResolverProxy,
    args: [Accounts.owner.address, v1.universalResolver.address]
  })
  const managedUniversalResolverProxy = yield* Artifact.deploy(ctx, {
    label: "v2.managedUniversalResolverProxy",
    name: build(network, "v2/ManagedUniversalResolverProxy"),
    abi: Abis.v2.universalResolverProxy,
    args: [Accounts.owner.address, v1.universalResolver.address]
  })
  yield* ctx.write(universalResolver, "upgradeTo", [managedUniversalResolverProxy.address], owner)
  yield* ctx.write(managedUniversalResolverProxy, "upgradeTo", [universalResolverImplementation.address], owner)

  return {
    migrationHelper,
    universalHelper,
    universalResolverImplementation,
    universalResolverV1,
    universalResolver,
    managedUniversalResolverProxy
  }
})
