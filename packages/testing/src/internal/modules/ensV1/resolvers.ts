import * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"

/**
 * The public resolver, the default reverse resolver, the universal resolver with its batch gateway, and the
 * migration helper, wired as on mainnet.
 */
export const deployResolvers = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  contracts: {
    readonly registry: ContractRef.ContractRef<typeof Abis.v1.ensRegistry>
    readonly reverseRegistrar: ContractRef.ContractRef<typeof Abis.v1.reverseRegistrar>
    readonly baseRegistrar: ContractRef.ContractRef<typeof Abis.v1.baseRegistrar>
    readonly nameWrapper: ContractRef.ContractRef<typeof Abis.v1.nameWrapper>
    readonly ethRegistrarController: ContractRef.ContractRef<typeof Abis.v1.ethRegistrarController>
    readonly defaultReverseRegistrar: ContractRef.ContractRef<typeof Abis.v1.defaultReverseRegistrar>
  }
) {
  const owner = { account: Accounts.owner }

  const publicResolver = yield* Artifact.deploy(ctx, {
    label: "v1.publicResolver",
    name: "v1/PublicResolver",
    abi: Abis.v1.publicResolver,
    args: [
      contracts.registry.address,
      contracts.nameWrapper.address,
      contracts.ethRegistrarController.address,
      contracts.reverseRegistrar.address
    ],
    salt: "none"
  })
  yield* ctx.write(contracts.reverseRegistrar, "setDefaultResolver", [publicResolver.address], owner)

  const defaultReverseResolver = yield* Artifact.deploy(ctx, {
    label: "v1.defaultReverseResolver",
    name: "v1/DefaultReverseResolver",
    args: [contracts.defaultReverseRegistrar.address],
    salt: "none"
  })
  yield* ctx.write(contracts.registry, "setResolver", [namehash("reverse"), defaultReverseResolver.address], owner)

  // viem answers `x-batch-gateway:true` itself, so CCIP-Read batches need no server.
  const batchGatewayProvider = yield* Artifact.deploy(ctx, {
    label: "v1.batchGatewayProvider",
    name: "v1/BatchGatewayProvider",
    args: [Accounts.owner.address, ["x-batch-gateway:true"]],
    salt: "none"
  })
  const universalResolver = yield* Artifact.deploy(ctx, {
    label: "v1.universalResolver",
    name: "v1/UniversalResolver",
    abi: Abis.v1.universalResolver,
    args: [Accounts.owner.address, contracts.registry.address, batchGatewayProvider.address],
    salt: "none"
  })

  const migrationHelper = yield* Artifact.deploy(ctx, {
    label: "v1.migrationHelper",
    name: "v1/MigrationHelper",
    abi: Abis.v1.migrationHelper,
    args: [contracts.baseRegistrar.address, contracts.nameWrapper.address],
    salt: "none"
  })
  yield* ctx.write(migrationHelper, "transferOwnership", [Accounts.owner.address])

  return { publicResolver, defaultReverseResolver, batchGatewayProvider, universalResolver, migrationHelper }
})
