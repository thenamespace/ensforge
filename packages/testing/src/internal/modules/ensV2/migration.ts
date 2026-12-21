import * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import type { ensV1 } from "../ensV1/module.ts"
import { build, type Network } from "./builds.ts"
import { deploymentRoles } from "./roles.ts"

/**
 * Migration from ENSv1: the unlocked and locked migration controllers, the wrapper registry implementation locked
 * names migrate into, and the batch registrar that carries ENSv1 registrations over before the launch. The locked
 * controller sits behind an EIP-173 proxy, as on mainnet.
 */
export const deployMigration = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  contracts: {
    readonly network: Network
    readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer>
    readonly labelStore: ContractRef.ContractRef<typeof Abis.v2.labelStore>
    readonly boxedEnsUriRenderer: ContractRef.ContractRef<typeof Abis.v2.boxedEnsUriRenderer>
    readonly verifiableFactory: ContractRef.ContractRef<typeof Abis.v2.verifiableFactory>
    readonly registryUpgradeSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet>
    readonly ethRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly ensV1Resolver: ContractRef.ContractRef<typeof Abis.v2.ensV1Resolver>
    readonly graveyard: ContractRef.ContractRef<typeof Abis.v2.graveyard>
    readonly publicResolver: ContractRef.ContractRef<typeof Abis.v2.publicResolver>
    readonly publicResolverSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet>
    readonly v1: SetupModule.Outputs<[typeof ensV1.ref]>["ensV1"]
  }
) {
  const { contractNamer, ethRegistry, graveyard, network, v1 } = contracts

  const unlockedMigrationController = yield* Artifact.deploy(ctx, {
    label: "v2.unlockedMigrationController",
    name: build(network, "v2/UnlockedMigrationController"),
    abi: Abis.v2.unlockedMigrationController,
    args: [v1.nameWrapper.address, graveyard.address, ethRegistry.address, contractNamer.address]
  })
  yield* ctx.write(ethRegistry, "grantRootRoles", [
    deploymentRoles.migrationController,
    unlockedMigrationController.address
  ])

  // Mainnet's build takes positional arguments; Sepolia's takes the struct of the `WrapperRegistry` ABI.
  const wrapperRegistryImplementation = network === "sepolia"
    ? yield* Artifact.deploy(ctx, {
      label: "v2.wrapperRegistryImplementation",
      name: "sepolia/WrapperRegistryImpl",
      abi: Abis.v2.wrapperRegistry,
      args: [{
        nameWrapper: v1.nameWrapper.address,
        graveyard: graveyard.address,
        verifiableFactory: contracts.verifiableFactory.address,
        publicResolverSet: contracts.publicResolverSet.address,
        publicResolver: contracts.publicResolver.address,
        labelStore: contracts.labelStore.address,
        namer: Accounts.owner.address,
        upgradeSet: contracts.registryUpgradeSet.address,
        upgradeable: [],
        ensV1Resolver: contracts.ensV1Resolver.address,
        uriRenderer: contracts.boxedEnsUriRenderer.address
      }]
    })
    : yield* Artifact.deploy(ctx, {
      label: "v2.wrapperRegistryImplementation",
      name: "v2/WrapperRegistryImpl",
      args: [
        v1.nameWrapper.address,
        graveyard.address,
        contracts.verifiableFactory.address,
        contracts.ensV1Resolver.address,
        contracts.registryUpgradeSet.address,
        contracts.labelStore.address,
        contracts.boxedEnsUriRenderer.address,
        contracts.publicResolverSet.address,
        contracts.publicResolver.address,
        Accounts.owner.address
      ]
    })

  const lockedMigrationControllerImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.lockedMigrationControllerImplementation",
    name: build(network, "v2/LockedMigrationControllerImplementation"),
    abi: Abis.v2.lockedMigrationController,
    args: [
      v1.nameWrapper.address,
      graveyard.address,
      ethRegistry.address,
      contracts.verifiableFactory.address,
      wrapperRegistryImplementation.address,
      contracts.publicResolverSet.address,
      contracts.publicResolver.address,
      contractNamer.address
    ]
  })
  const lockedMigrationControllerProxy = yield* Artifact.deploy(ctx, {
    label: "v2.lockedMigrationControllerProxy",
    name: build(network, "v2/LockedMigrationControllerProxy"),
    args: [lockedMigrationControllerImplementation.address, Accounts.owner.address, "0x"]
  })
  const lockedMigrationController = yield* ctx.at({
    label: "v2.lockedMigrationController",
    abi: Abis.v2.lockedMigrationController,
    address: lockedMigrationControllerProxy.address
  })
  yield* ctx.write(ethRegistry, "grantRootRoles", [
    deploymentRoles.migrationController,
    lockedMigrationController.address
  ])

  const batchRegistrar = yield* Artifact.deploy(ctx, {
    label: "v2.batchRegistrar",
    name: build(network, "v2/BatchRegistrar"),
    abi: Abis.v2.batchRegistrar,
    args: [ethRegistry.address, ctx.accounts.deployer.address]
  })
  yield* ctx.write(ethRegistry, "grantRootRoles", [deploymentRoles.batchRegistrar, batchRegistrar.address])

  return {
    unlockedMigrationController,
    wrapperRegistryImplementation,
    lockedMigrationControllerImplementation,
    lockedMigrationController,
    batchRegistrar
  }
})
