import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import type { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, maxUint64, zeroAddress } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import { build, type Network } from "./builds.ts"
import { deploymentRoles } from "./roles.ts"

/**
 * What every ENSv2 contract builds on, then the root and `.eth` registries: the ContractNamer behind its proxy, the
 * LabelStore, the token URI renderers, the VerifiableFactories (one on Sepolia) and the registry upgrade set. The root registry
 * holds `eth` with the `.eth` registry under it, both owned by the module's deployer until the launch, and the owner
 * manages their names and URIs.
 */
export const deployRegistries = Effect.fnUntraced(function*(ctx: SetupModule.Context<unknown>, network: Network) {
  const deployer = ctx.accounts.deployer.address
  const upgrade = network === "sepolia" ? deploymentRoles.sepoliaUpgrade : BigInt("0")

  const contractNamerImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.contractNamerImplementation",
    name: build(network, "v2/ContractNamerImplementation"),
    abi: Abis.v2.contractNamer
  })
  const contractNamerProxy = yield* Artifact.deploy(ctx, {
    label: "v2.contractNamerProxy",
    name: build(network, "v2/ContractNamerProxy"),
    args: [
      contractNamerImplementation.address,
      encodeFunctionData({ abi: Abis.v2.contractNamer, functionName: "initialize", args: [Accounts.owner.address] })
    ]
  })
  const contractNamer = yield* ctx.at({
    label: "v2.contractNamer",
    abi: Abis.v2.contractNamer,
    address: contractNamerProxy.address
  })
  const labelStore = yield* Artifact.deploy(ctx, {
    label: "v2.labelStore",
    name: build(network, "v2/LabelStore"),
    abi: Abis.v2.labelStore,
    args: [contractNamer.address]
  })

  const ensUriRenderer = yield* Artifact.deploy(ctx, {
    label: "v2.ensUriRenderer",
    name: build(network, "v2/ENSURIRenderer"),
    abi: Abis.v2.ensUriRenderer,
    args: [Accounts.owner.address, `https://metadata.ens.domains/${network}/0x`, "/", ".json"]
  })
  const boxedEnsUriRenderer = yield* Artifact.deploy(ctx, {
    label: "v2.boxedEnsUriRenderer",
    name: build(network, "v2/BoxedENSURIRenderer"),
    abi: Abis.v2.boxedEnsUriRenderer,
    args: [Accounts.owner.address, ensUriRenderer.address]
  })
  const verifiableFactory = yield* Artifact.deploy(ctx, {
    label: "v2.verifiableFactory",
    name: build(network, "v2/VerifiableFactory"),
    abi: Abis.v2.verifiableFactory
  })
  // Sepolia deploys user registries through the same factory.
  const userRegistryFactory = network === "sepolia" ? verifiableFactory : yield* Artifact.deploy(ctx, {
    label: "v2.userRegistryFactory",
    name: "v2/UserRegistryVerifiableFactory",
    abi: Abis.v2.verifiableFactory
  })
  const registryUpgradeSet = yield* Artifact.deploy(ctx, {
    label: "v2.registryUpgradeSet",
    name: build(network, "v2/RegistryUpgradeSet"),
    abi: Abis.v2.permissionedAddressSet,
    args: [Accounts.owner.address]
  })

  const rootRegistry = yield* Artifact.deploy(ctx, {
    label: "v2.rootRegistry",
    name: build(network, "v2/RootRegistry"),
    abi: Abis.v2.permissionedRegistry,
    args: [labelStore.address, deployer, deploymentRoles.ownerRoot | upgrade]
  })
  yield* ctx.write(rootRegistry, "setURI", ["", ensUriRenderer.address])
  yield* ctx.write(rootRegistry, "grantRootRoles", [deploymentRoles.registryManager, Accounts.owner.address])

  const ethRegistry = yield* Artifact.deploy(ctx, {
    label: "v2.ethRegistry",
    name: build(network, "v2/ETHRegistry"),
    abi: Abis.v2.permissionedRegistry,
    args: [labelStore.address, deployer, deploymentRoles.ethRegistryDeployer | upgrade]
  })
  yield* ctx.write(ethRegistry, "setURI", ["", ensUriRenderer.address])
  yield* ctx.write(ethRegistry, "grantRootRoles", [deploymentRoles.registryManager, Accounts.owner.address])
  yield* ctx.write(rootRegistry, "register", [
    "eth",
    deployer,
    ethRegistry.address,
    zeroAddress,
    Roles.enhancedAccessControl.allRoles,
    maxUint64
  ])
  yield* ctx.write(ethRegistry, "setParent", [rootRegistry.address, "eth"])

  return {
    contractNamerImplementation,
    contractNamer,
    labelStore,
    ensUriRenderer,
    boxedEnsUriRenderer,
    verifiableFactory,
    userRegistryFactory,
    registryUpgradeSet,
    rootRegistry,
    ethRegistry
  }
})
