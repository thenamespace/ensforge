import * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import type { ensV1 } from "../ensV1/module.ts"
import { build, type Network } from "./builds.ts"
import { deploymentRoles } from "./roles.ts"

const day = BigInt("86400")
const year = BigInt("365") * day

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
  const owner = { account: Accounts.owner }

  const permissionedResolverImplementation = yield* Artifact.deploy(ctx, {
    label: "v2.permissionedResolverImplementation",
    name: build(network, "v2/PermissionedResolverImpl"),
    abi: Abis.v2.permissionedResolver,
    args: [Accounts.owner.address]
  })

  // As on mainnet, the current implementation accepts no upgrade from the previous one and neither is in the upgrade
  // set: registries created before keep the previous one. Sepolia has one implementation, named by the owner.
  const userRegistryArgs = [
    contracts.labelStore.address,
    network === "sepolia" ? Accounts.owner.address : contractNamer.address,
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
    args: [Accounts.owner.address]
  })
  yield* ctx.write(publicResolverSet, "approve", [v1.publicResolver.address, true], owner)

  // Yearly prices of $640, $160 and $8 for three, four and five or more code points, per second with 12 decimals,
  // rounded up, and discounts of 12.5%, 31.25% and 43.75% for two, three and six years.
  const priceScale = BigInt("10") ** BigInt("12")
  const discountDenominator = BigInt("10") ** BigInt("38")
  const rentPriceOracle = yield* Artifact.deploy(ctx, {
    label: "v2.rentPriceOracle",
    name: build(network, "v2/StandardRentPriceOracle"),
    abi: Abis.v2.standardRentPriceOracle,
    args: [
      Accounts.owner.address,
      Arr.map(
        [BigInt("0"), BigInt("0"), BigInt("640"), BigInt("160"), BigInt("8")],
        (yearly) => (yearly * priceScale + year - BigInt("1")) / year
      ),
      [
        { duration: BigInt("2") * year, numer: discountDenominator * BigInt("7") / BigInt("8") },
        { duration: BigInt("3") * year, numer: discountDenominator * BigInt("11") / BigInt("16") },
        { duration: BigInt("6") * year, numer: discountDenominator * BigInt("9") / BigInt("16") }
      ],
      discountDenominator,
      BigInt("100000000") * priceScale,
      day,
      BigInt("21") * day,
      [
        { paymentToken: contracts.paymentTokens.usdc.address, numer: BigInt("1"), denom: BigInt("10") ** BigInt("6") },
        { paymentToken: contracts.paymentTokens.dai.address, numer: BigInt("10") ** BigInt("6"), denom: BigInt("1") }
      ]
    ]
  })

  const gracePeriod = BigInt("28") * day
  const ethRegistrar = yield* Artifact.deploy(ctx, {
    label: "v2.ethRegistrar",
    name: build(network, "v2/ETHRegistrar"),
    abi: Abis.v2.ethRegistrar,
    args: [
      Accounts.owner.address,
      ethRegistry.address,
      Accounts.owner.address,
      rentPriceOracle.address,
      gracePeriod,
      BigInt("60"),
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
      Accounts.owner.address,
      ethRegistry.address,
      Accounts.owner.address,
      rentPriceOracle.address,
      gracePeriod,
      BigInt("1") + BigInt("90") * day - gracePeriod,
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
