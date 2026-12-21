import { DevnetError, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  encodeFunctionData,
  type EncodeFunctionDataParameters,
  labelhash
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import * as Accounts from "../../Accounts.ts"
import { moduleDeployer } from "../deployer.ts"
import type { Factory } from "../factory.ts"
import { sourceInputs } from "../inputs.ts"
import { ensV1 } from "./ensV1/module.ts"
import { ensV2 } from "./ensV2/module.ts"
import { deploymentRoles } from "./ensV2/roles.ts"
import { premigration } from "./premigration.ts"

/**
 * The ENSv2 launch, as the chain of ENSv2's network shows it: ENSv1's `.eth` controllers and the NameWrapper stop
 * registering, the Graveyard and `ETHRenewerV1` become registrar controllers and the renewer owns the BaseRegistrar.
 * Then the batch registrars lose their roles, the root names `eth` and `reverse` go to the name owner, and the
 * registries' root roles pass from the ENSv2 deployer to the owner.
 *
 * Mainnet also renounced the NameWrapper and the batch registrars and locked `eth` on the root. Sepolia, run by one
 * key, kept them, so the owner gets the batch registrars there.
 */
export const cutover: Factory<"cutover", {}, {}, {}, "ensV1" | "ensV2", unknown, unknown> = SetupModule.define()({
  name: "cutover",
  identifier: "ensforge/cutover",
  version: "1",
  // The premigration reserves names before the launch, where fixtures are seeded.
  dependsOn: [ensV1.ref, ensV2.ref, SetupModule.optional(premigration.ref)],
  inputs: sourceInputs(
    new URL("./cutover.ts", import.meta.url),
    new URL("./ensV2/roles.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const v1 = ctx.modules.ensV1
    const v2 = ctx.modules.ensV2
    // `ensV2`'s deployer holds the registries until now.
    const v2Deployer = moduleDeployer("ensV2")
    const call = <const abi extends Abi, const fn extends ContractFunctionName<abi, "nonpayable" | "payable">>(
      contract: { readonly address: Address; readonly abi: abi },
      functionName: fn,
      args: ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
      account: PrivateKeyAccount = Accounts.owner
    ) =>
      ctx.send({
        account,
        to: contract.address,
        data: encodeFunctionData({ abi: contract.abi, functionName, args } as EncodeFunctionDataParameters)
      })

    const mainnet = v2.network === "mainnet"
    const deployerRoles = mainnet ? BigInt("0") : deploymentRoles.sepoliaUpgrade

    if (mainnet) {
      yield* call(v1.nameWrapper, "renounceOwnership", [])
    }
    for (
      const controller of [
        v1.legacyEthRegistrarController,
        v1.ethRegistrarController,
        v1.wrappedEthRegistrarController,
        v1.nameWrapper
      ]
    ) {
      yield* call(v1.registrarSecurityController, "removeRegistrarController", [controller.address])
    }
    yield* call(v1.registrarSecurityController, "addRegistrarController", [v2.graveyard.address])
    yield* call(v1.registrarSecurityController, "addRegistrarController", [v2.ethRenewerV1.address])
    // Last: renewals sync the NameWrapper through owner-only BaseRegistrar calls.
    yield* call(v1.registrarSecurityController, "transferRegistrarOwnership", [v2.ethRenewerV1.address])
    if (mainnet) {
      yield* call(v1.root, "lock", [labelhash("eth")])
    }

    yield* call(
      v2.ethRegistry,
      "revokeRootRoles",
      [deploymentRoles.batchRegistrar, v2.batchRegistrar.address],
      v2Deployer
    )
    for (const label of ["eth", "reverse"]) {
      const tokenId = yield* Effect.tryPromise({
        try: () => v2.rootRegistry.read.findTokenId([label]),
        catch: (cause) =>
          new DevnetError.ViemFailed({ errorName: "ReadFailed", description: `findTokenId("${label}")`, cause })
      })
      yield* call(
        v2.rootRegistry,
        "safeTransferFrom",
        [v2Deployer.address, Accounts.nameOwner.address, tokenId, BigInt("1"), "0x"],
        v2Deployer
      )
    }
    for (
      const [registry, granted] of [
        [v2.rootRegistry, deploymentRoles.ownerRoot],
        [v2.ethRegistry, deploymentRoles.ethRegistryDeployer]
      ] as const
    ) {
      yield* call(
        registry,
        "grantRootRoles",
        [deploymentRoles.ownerRoot | deployerRoles, Accounts.owner.address],
        v2Deployer
      )
      yield* call(registry, "revokeRootRoles", [granted | deployerRoles, v2Deployer.address], v2Deployer)
    }
    for (const batchRegistrar of [v2.batchRegistrar, v2.rootBatchRegistrar]) {
      yield* mainnet
        ? call(batchRegistrar, "renounceOwnership", [], v2Deployer)
        : call(batchRegistrar, "transferOwnership", [Accounts.owner.address], v2Deployer)
    }

    return {}
  })
})
