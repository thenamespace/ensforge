import { DevnetError, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  encodeFunctionData,
  type EncodeFunctionDataParameters,
  keccak256,
  labelhash,
  toHex
} from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

import { accounts } from "../accounts.ts"
import { sourceInputs } from "../inputs.ts"
import { ensV1 } from "./ensV1/index.ts"
import { ensV2 } from "./ensV2/index.ts"
import { deploymentRoles } from "./ensV2/roles.ts"

/**
 * Mainnet's ENSv2 launch, as its chain shows it: ENSv1's `.eth` controllers and the NameWrapper stop registering,
 * the Graveyard and `ETHRenewerV1` become registrar controllers, the renewer owns the BaseRegistrar and the root
 * locks `eth`. Then the batch registrars lose their roles and owners, the root names `eth` and `reverse` go to the
 * name owner, and the registries' root roles pass from the ENSv2 deployer to the owner.
 *
 * @internal
 */
export const cutover = SetupModule.define()({
  name: "cutover",
  identifier: "ensforge/cutover",
  version: "1",
  dependsOn: [ensV1.ref, ensV2.ref],
  inputs: sourceInputs(
    new URL("./cutover.ts", import.meta.url),
    new URL("./ensV2/roles.ts", import.meta.url),
    new URL("../accounts.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const v1 = ctx.modules.ensV1
    const v2 = ctx.modules.ensV2
    // `ensV2`'s deployer holds the registries until now. devnet derives a module's deployer from the module's name.
    const v2Deployer = privateKeyToAccount(keccak256(toHex("devnet/deployer/ensV2")))
    const call = <const abi extends Abi, const fn extends ContractFunctionName<abi, "nonpayable" | "payable">>(
      contract: { readonly address: Address; readonly abi: abi },
      functionName: fn,
      args: ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
      account: PrivateKeyAccount = accounts.owner
    ) =>
      ctx.send({
        account,
        to: contract.address,
        data: encodeFunctionData({ abi: contract.abi, functionName, args } as EncodeFunctionDataParameters)
      })

    yield* call(v1.nameWrapper, "renounceOwnership", [])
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
    yield* call(v1.root, "lock", [labelhash("eth")])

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
        [v2Deployer.address, accounts.nameOwner.address, tokenId, 1n, "0x"],
        v2Deployer
      )
    }
    for (
      const [registry, deployerRoles] of [
        [v2.rootRegistry, deploymentRoles.ownerRoot],
        [v2.ethRegistry, deploymentRoles.ethRegistryDeployer]
      ] as const
    ) {
      yield* call(registry, "grantRootRoles", [deploymentRoles.ownerRoot, accounts.owner.address], v2Deployer)
      yield* call(registry, "revokeRootRoles", [deployerRoles, v2Deployer.address], v2Deployer)
    }
    yield* call(v2.batchRegistrar, "renounceOwnership", [], v2Deployer)
    yield* call(v2.rootBatchRegistrar, "renounceOwnership", [], v2Deployer)

    return {}
  })
})
