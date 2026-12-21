import * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, zeroAddress } from "viem"

import * as Accounts from "../../../Accounts.ts"
import * as Artifact from "../../Artifact.ts"
import type { ensV1 } from "../ensV1/module.ts"
import { build, type Network } from "./builds.ts"

/**
 * Hosted Contract Accounts: the standalone factory, the reverse registrar adapters that let an HCA's owner set its
 * names, the owner-and-session validator and the approved implementation on EntryPoint v0.7. As on upstream's local
 * devnet, `MockRegistrationIntentExecutor` stands in for Rhinestone's intent executor and gas-refund paymaster.
 * `sessionHashes` exposes the validator's session hashing to tests.
 */
export const deployHca = Effect.fnUntraced(function*(
  ctx: SetupModule.Context<unknown>,
  contracts: {
    readonly network: Network
    readonly entryPoint: Address
    readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer>
    readonly verifiableFactory: ContractRef.ContractRef<typeof Abis.v2.verifiableFactory>
    readonly ethRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry>
    readonly permissionedResolverImplementation: ContractRef.ContractRef<typeof Abis.v2.permissionedResolver>
    readonly v1: SetupModule.Outputs<[typeof ensV1.ref]>["ensV1"]
  }
) {
  const { contractNamer, network, verifiableFactory, v1 } = contracts
  const owner = { account: Accounts.owner }

  const intentExecutor = yield* Artifact.deploy(ctx, {
    label: "hca.intentExecutor",
    name: build(network, "hca/MockRegistrationIntentExecutor")
  })
  const standaloneFactory = yield* Artifact.deploy(ctx, {
    label: "hca.standaloneFactory",
    name: build(network, "hca/StandaloneHCAFactory"),
    abi: Abis.v2.standaloneHcaFactory,
    args: [verifiableFactory.address, Accounts.owner.address]
  })

  const defaultReverseRegistrarAdapter = yield* Artifact.deploy(ctx, {
    label: "v2.defaultReverseRegistrarAdapter",
    name: build(network, "v2/DefaultReverseRegistrarAdapter"),
    abi: Abis.v2.defaultReverseRegistrarAdapter,
    args: [v1.defaultReverseRegistrar.address, standaloneFactory.address, contractNamer.address]
  })
  yield* ctx.send({
    account: Accounts.owner,
    to: v1.defaultReverseRegistrar.address,
    data: encodeFunctionData({
      abi: v1.defaultReverseRegistrar.abi,
      functionName: "setController",
      args: [defaultReverseRegistrarAdapter.address, true]
    })
  })
  const reverseRegistrarAdapter = yield* Artifact.deploy(ctx, {
    label: "v2.reverseRegistrarAdapter",
    name: build(network, "v2/ReverseRegistrarAdapter"),
    abi: Abis.v2.reverseRegistrarAdapter,
    args: [v1.reverseRegistrar.address, standaloneFactory.address, contractNamer.address]
  })
  yield* ctx.send({
    account: Accounts.owner,
    to: v1.reverseRegistrar.address,
    data: encodeFunctionData({
      abi: v1.reverseRegistrar.abi,
      functionName: "setController",
      args: [reverseRegistrarAdapter.address, true]
    })
  })

  const ownerAndSessionValidator = yield* Artifact.deploy(ctx, {
    label: "hca.ownerAndSessionValidator",
    name: build(network, "hca/HCAOwnerAndSessionValidator"),
    abi: Abis.v2.hcaOwnerAndSessionValidator,
    args: [
      defaultReverseRegistrarAdapter.address,
      reverseRegistrarAdapter.address,
      contracts.permissionedResolverImplementation.address,
      contracts.ethRegistry.address,
      verifiableFactory.address,
      intentExecutor.address,
      intentExecutor.address
    ]
  })
  const upgradeSet = yield* Artifact.deploy(ctx, {
    label: "hca.upgradeSet",
    name: build(network, "hca/HCAUpgradeSet"),
    abi: Abis.v2.permissionedAddressSet,
    args: [Accounts.owner.address]
  })
  const standaloneImplementation = yield* Artifact.deploy(ctx, {
    label: "hca.standaloneImplementation",
    name: build(network, "hca/StandaloneHCAImplementation"),
    abi: Abis.v2.standaloneSingleOwnerHca,
    args: [
      contracts.entryPoint,
      ownerAndSessionValidator.address,
      intentExecutor.address,
      "0x",
      upgradeSet.address,
      zeroAddress,
      standaloneFactory.address
    ]
  })
  yield* ctx.write(standaloneFactory, "setImplementationApproval", [standaloneImplementation.address, true], owner)

  const sessionHashes = yield* Artifact.deploy(ctx, {
    label: "hca.sessionHashes",
    name: build(network, "hca/HCASessionHashes"),
    args: [verifiableFactory.address]
  })

  return {
    entryPoint: contracts.entryPoint,
    intentExecutor,
    standaloneFactory,
    defaultReverseRegistrarAdapter,
    reverseRegistrarAdapter,
    ownerAndSessionValidator,
    upgradeSet,
    standaloneImplementation,
    sessionHashes
  }
})
