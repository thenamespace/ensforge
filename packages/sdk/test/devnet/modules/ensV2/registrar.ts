import { Abis } from "@ensforge/contracts"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import { accounts } from "../../accounts.ts"
import * as Artifact from "../../Artifact.ts"
import type { ensV1 } from "../ensV1/index.ts"
import { build, type Network } from "./builds.ts"
import { deploymentRoles } from "./roles.ts"

const day = 86_400n
const year = 365n * day

/**
 * The resolver and registry implementations, the public resolver and its set, then `.eth` registration: the rent
 * price oracle with mainnet's prices, the `ETHRegistrar`, and the `ETHRenewerV1` that renews ENSv1 names once ENSv1
 * stops. Fees go to the owner.
 */
export const deployRegistrar = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  contracts: {
    readonly network: Network
    readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer>
    readonly labelStore: ContractRef.ContractRef<typeof Abis.v2.labelStore>
    readonly registryUpgradeSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet>
    readonly boxedEnsUriRenderer: ContractRef.ContractRef<typeof Abis.v2.boxedEnsUriRenderer>
    readonly rootRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly ethRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly paymentTokens: {
      readonly usdc: { readonly address: Address }
      readonly dai: { readonly address: Address }
    }
    readonly v1: SetupModule.Outputs<[typeof ensV1.ref]>["ensV1"]
  }
) {
  const { contractNamer, ethRegistry, network, v1 } = contracts
  const owner = { account: accounts.owner }

  const permissionedResolverImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.permissionedResolverImplementation",
    name: build(network, "v2/PermissionedResolverImpl"),
    abi: Abis.v2.permissionedResolver,
    args: [accounts.owner.address]
  })

  // As on mainnet, the current implementation accepts no upgrade from the previous one and neither is in the upgrade
  // set: registries created before keep the previous one. Sepolia has one implementation, named by the owner.
  const userRegistryArgs = [
    contracts.labelStore.address,
    network === "sepolia" ? accounts.owner.address : contractNamer.address,
    contracts.registryUpgradeSet.address,
    [],
    contracts.boxedEnsUriRenderer.address
  ] as const
  const userRegistryImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.userRegistryImplementation",
    name: build(network, "v2/UserRegistryImpl"),
    abi: Abis.v2.userRegistry,
    args: userRegistryArgs
  })
  const previousUserRegistryImplementation = network === "sepolia" ? null : yield* Artifact.deploy(ctx, {
    label: "v2.previousUserRegistryImplementation",
    name: build(network, "v2/UserRegistryImplPrevious"),
    abi: Abis.v2.userRegistry,
    args: userRegistryArgs
  })

  const graveyard = yield* Artifact.deploy(ctx, {
    label: "v2.graveyard",
    name: build(network, "v2/Graveyard"),
    abi: Abis.v2.graveyard,
    args: [v1.nameWrapper.address, contractNamer.address]
  })
  const publicResolver = yield* Artifact.deploy(ctx, {
    label: "v2.publicResolver",
    name: build(network, "v2/PublicResolverV2"),
    abi: Abis.v2.publicResolver,
    args: [v1.nameWrapper.address, contracts.rootRegistry.address, contractNamer.address]
  })
  const publicResolverSet = yield* Artifact.deploy(ctx, {
    label: "v2.publicResolverSet",
    name: build(network, "v2/PublicResolverSet"),
    abi: Abis.v2.permissionedAddressSet,
    args: [accounts.owner.address]
  })
  yield* ctx.write(publicResolverSet, "approve", [v1.publicResolver.address, true], owner)

  // Yearly prices of $640, $160 and $8 for three, four and five or more code points, per second with 12 decimals,
  // rounded up, and discounts of 12.5%, 31.25% and 43.75% for two, three and six years.
  const priceScale = 10n ** 12n
  const discountDenominator = 10n ** 38n
  const rentPriceOracle = yield* Artifact.deploy(ctx, {
    label: "v2.rentPriceOracle",
    name: build(network, "v2/StandardRentPriceOracle"),
    abi: Abis.v2.standardRentPriceOracle,
    args: [
      accounts.owner.address,
      Arr.map([0n, 0n, 640n, 160n, 8n], (yearly) => (yearly * priceScale + year - 1n) / year),
      [
        { duration: 2n * year, numer: discountDenominator * 7n / 8n },
        { duration: 3n * year, numer: discountDenominator * 11n / 16n },
        { duration: 6n * year, numer: discountDenominator * 9n / 16n }
      ],
      discountDenominator,
      100_000_000n * priceScale,
      day,
      21n * day,
      [
        { paymentToken: contracts.paymentTokens.usdc.address, numer: 1n, denom: 10n ** 6n },
        { paymentToken: contracts.paymentTokens.dai.address, numer: 10n ** 6n, denom: 1n }
      ]
    ]
  })

  const gracePeriod = 28n * day
  const ethRegistrar = yield* Artifact.deploy(ctx, {
    label: "v2.ethRegistrar",
    name: build(network, "v2/ETHRegistrar"),
    abi: Abis.v2.ethRegistrar,
    args: [
      accounts.owner.address,
      ethRegistry.address,
      accounts.owner.address,
      rentPriceOracle.address,
      gracePeriod,
      60n,
      day,
      gracePeriod
    ]
  })
  yield* ctx.write(ethRegistry, "grantRootRoles", [deploymentRoles.ethRegistrar, ethRegistrar.address])

  // ENSv1 names keep ENSv1's 90-day grace period until they migrate: the bonus is the difference, plus a second.
  const ethRenewerV1 = yield* Artifact.deploy(ctx, {
    label: "v2.ethRenewerV1",
    name: build(network, "v2/ETHRenewerV1"),
    abi: Abis.v2.ethRenewerV1,
    args: [
      accounts.owner.address,
      ethRegistry.address,
      accounts.owner.address,
      rentPriceOracle.address,
      gracePeriod,
      1n + 90n * day - gracePeriod,
      v1.nameWrapper.address,
      v1.wrappedEthRegistrarController.address
    ]
  })
  yield* ctx.write(ethRegistry, "grantRootRoles", [deploymentRoles.ethRenewerV1, ethRenewerV1.address])

  return {
    permissionedResolverImplementation,
    userRegistryImplementation,
    previousUserRegistryImplementation,
    graveyard,
    publicResolver,
    publicResolverSet,
    rentPriceOracle,
    ethRegistrar,
    ethRenewerV1
  }
})
