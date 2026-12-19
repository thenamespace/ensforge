import { Abis } from "@ensforge/contracts"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { labelhash, namehash } from "viem"

import { accounts } from "../../accounts.ts"
import * as Artifact from "../../Artifact.ts"

/**
 * The `.eth` registrar and its controllers, in the order ENS deployed them: the base registrar under its security
 * controller, the owned `.eth` resolver, the price oracle, the 2020 controller, the NameWrapper with its controller,
 * and the current controller with the default reverse registrar. Each controller's interface is registered on the
 * `.eth` resolver as on mainnet.
 */
export const deployRegistrars = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  { registry, reverseRegistrar, root }: {
    readonly registry: ContractRef.ContractRef<typeof Abis.v1.ensRegistry>
    readonly reverseRegistrar: ContractRef.ContractRef<typeof Abis.v1.reverseRegistrar>
    readonly root: ContractRef.ContractRef<typeof Abis.v1.root>
  }
) {
  const owner = { account: accounts.owner }
  const eth = namehash("eth")

  const baseRegistrar = yield* Artifact.deploy(ctx, {
    label: "v1.baseRegistrar",
    name: "v1/BaseRegistrarImplementation",
    abi: Abis.v1.baseRegistrar,
    args: [registry.address, eth],
    salt: "none"
  })
  const registrarSecurityController = yield* Artifact.deploy(ctx, {
    label: "v1.registrarSecurityController",
    name: "v1/RegistrarSecurityController",
    args: [baseRegistrar.address],
    salt: "none"
  })
  yield* ctx.write(registrarSecurityController, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(baseRegistrar, "transferOwnership", [registrarSecurityController.address])
  yield* ctx.write(root, "setSubnodeOwner", [labelhash("eth"), baseRegistrar.address], owner)

  const ethResolver = yield* Artifact.deploy(ctx, { label: "v1.ethResolver", name: "v1/OwnedResolver", salt: "none" })
  yield* ctx.write(ethResolver, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(registrarSecurityController, "setRegistrarResolver", [ethResolver.address], owner)

  // Stands in for Chainlink's ETH/USD feed: $1600 with 8 decimals. The premium starts at $100M and halves daily.
  const usdOracle = yield* Artifact.deploy(ctx, {
    label: "v1.usdOracle",
    name: "v1/DummyOracle",
    args: [160_000_000_000n],
    salt: "none"
  })
  const priceOracle = yield* Artifact.deploy(ctx, {
    label: "v1.priceOracle",
    name: "v1/ExponentialPremiumPriceOracle",
    abi: Abis.v1.exponentialPremiumPriceOracle,
    args: [
      usdOracle.address,
      [0n, 0n, 20_294_266_869_609n, 5_073_566_717_402n, 158_548_959_919n],
      100_000_000_000_000_000_000_000_000n,
      21n
    ],
    salt: "none"
  })

  // Registered unwrapped names from 2020 until the NameWrapper, and stays a registrar controller until the ENSv2
  // launch. Mainnet keeps its commitments for up to 7 days.
  const legacyEthRegistrarController = yield* Artifact.deploy(ctx, {
    label: "v1.legacyEthRegistrarController",
    name: "v1/LegacyETHRegistrarController",
    args: [baseRegistrar.address, priceOracle.address, 60n, 604_800n],
    salt: "none"
  })
  yield* ctx.write(registrarSecurityController, "addRegistrarController", [legacyEthRegistrarController.address], owner)
  yield* ctx.write(ethResolver, "setInterface", [eth, "0x018fac06", legacyEthRegistrarController.address], owner)

  const staticMetadataService = yield* Artifact.deploy(ctx, {
    label: "v1.staticMetadataService",
    name: "v1/StaticMetadataService",
    args: ["ens-metadata-service.appspot.com/name/0x{id}"],
    salt: "none"
  })
  const nameWrapper = yield* Artifact.deploy(ctx, {
    label: "v1.nameWrapper",
    name: "v1/NameWrapper",
    abi: Abis.v1.nameWrapper,
    args: [registry.address, baseRegistrar.address, staticMetadataService.address],
    salt: "none"
  })
  yield* ctx.write(nameWrapper, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(registrarSecurityController, "addRegistrarController", [nameWrapper.address], owner)
  yield* ctx.write(ethResolver, "setInterface", [eth, "0x019a38fe", nameWrapper.address], owner)

  const wrappedEthRegistrarController = yield* Artifact.deploy(ctx, {
    label: "v1.wrappedEthRegistrarController",
    name: "v1/WrappedETHRegistrarController",
    abi: Abis.v1.wrappedEthRegistrarController,
    args: [
      baseRegistrar.address,
      priceOracle.address,
      60n,
      86_400n,
      reverseRegistrar.address,
      nameWrapper.address,
      registry.address
    ],
    salt: "none"
  })
  yield* ctx.write(wrappedEthRegistrarController, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(nameWrapper, "setController", [wrappedEthRegistrarController.address, true], owner)
  yield* ctx.write(
    registrarSecurityController,
    "addRegistrarController",
    [wrappedEthRegistrarController.address],
    owner
  )
  yield* ctx.write(reverseRegistrar, "setController", [wrappedEthRegistrarController.address, true], owner)
  yield* ctx.write(ethResolver, "setInterface", [eth, "0x612e8c09", wrappedEthRegistrarController.address], owner)

  const defaultReverseRegistrar = yield* Artifact.deploy(ctx, {
    label: "v1.defaultReverseRegistrar",
    name: "v1/DefaultReverseRegistrar",
    abi: Abis.v1.defaultReverseRegistrar,
    salt: "none"
  })
  yield* ctx.write(defaultReverseRegistrar, "transferOwnership", [accounts.owner.address])
  const ethRegistrarController = yield* Artifact.deploy(ctx, {
    label: "v1.ethRegistrarController",
    name: "v1/ETHRegistrarController",
    abi: Abis.v1.ethRegistrarController,
    args: [
      baseRegistrar.address,
      priceOracle.address,
      60n,
      86_400n,
      reverseRegistrar.address,
      defaultReverseRegistrar.address,
      registry.address
    ],
    salt: "none"
  })
  yield* ctx.write(ethRegistrarController, "transferOwnership", [accounts.owner.address])
  yield* ctx.write(registrarSecurityController, "addRegistrarController", [ethRegistrarController.address], owner)
  yield* ctx.write(reverseRegistrar, "setController", [ethRegistrarController.address, true], owner)
  yield* ctx.write(defaultReverseRegistrar, "setController", [ethRegistrarController.address, true], owner)
  yield* ctx.write(ethResolver, "setInterface", [eth, "0xe4f37f79", ethRegistrarController.address], owner)

  // Not registered on the `.eth` resolver, as on mainnet.
  const bulkRenewal = yield* Artifact.deploy(ctx, {
    label: "v1.bulkRenewal",
    name: "v1/StaticBulkRenewal",
    abi: Abis.v1.staticBulkRenewal,
    args: [ethRegistrarController.address],
    salt: "none"
  })

  return {
    baseRegistrar,
    registrarSecurityController,
    ethResolver,
    usdOracle,
    priceOracle,
    legacyEthRegistrarController,
    staticMetadataService,
    nameWrapper,
    wrappedEthRegistrarController,
    defaultReverseRegistrar,
    ethRegistrarController,
    bulkRenewal
  }
})
