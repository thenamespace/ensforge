import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import { DevnetError, SetupModule } from "devnet/effect"
import type { DevnetClient } from "devnet/viem"
import * as Effect from "effect/Effect"
import { encodeFunctionData, labelhash, namehash } from "viem"

import * as Accounts from "../../Accounts.ts"
import type * as DevnetContracts from "../../DevnetContracts.ts"
import * as Artifact from "../Artifact.ts"
import type { Factory } from "../factory.ts"
import { sourceInputs } from "../inputs.ts"
import { l2Chains } from "../l2Chains.ts"
import { ensV1 } from "./ensV1/module.ts"
import { ensV2 } from "./ensV2/module.ts"
import { mocks } from "./mocks.ts"

/**
 * The gateway URL the families' Ethereum resolvers name until `ensGateways` points them at its own: nothing listens
 * there, so a lookup fails fast.
 */
export const unservedGateway = "http://127.0.0.1:1/{sender}/{data}.json"

/**
 * The Namespace resolution types the older hybrid resolvers serve: chain IDs, and 9999 for Namespace's off-chain
 * database.
 */
export const resolutionTypes = { offchain: BigInt("9999"), base: BigInt("8453"), optimism: BigInt("10") } as const

/**
 * `HybridResolverV2`'s routes, as on mainnet: 1 off-chain, 2 Base, 3 OP Mainnet.
 */
export const routes = { offchain: BigInt("1"), base: BigInt("2"), optimism: BigInt("3") } as const

/**
 * Each L2 namespace family's resolver on Ethereum, through which mainnet resolves `base.eth`, `linea.eth`,
 * `celo.eth` and the Durin and Namespace parents. They trust `Accounts.gatewaySigner` and name `unservedGateway` until the
 * gateways start. Linea's resolver verifies L2 state proofs, which a devnet cannot produce, so a gateway resolver that
 * returns the gateway's answer stands in for it. The module's deployer owns them all, as each family's operator does
 * on mainnet.
 *
 * Durin's L1Resolver and Namespace's resolvers read the ENS registry at its mainnet address, so a forwarder to the
 * devnet's registry runs there, and Durin's resolves `namewrapper.eth` to the NameWrapper, as on mainnet.
 *
 * The L2 primary names of the chains with ENS's `L2ReverseRegistrar` (`<coinType>.reverse`) resolve through the mocks'
 * gateway resolver, which returns what the gateway reads from each chain's registrar, where mainnet verifies proofs.
 */
export const l2Families: Factory<
  "l2Families",
  {},
  DevnetContracts.L2Families,
  {},
  "ensV1" | "ensV2" | "mocks",
  unknown,
  unknown
> = SetupModule.define()({
  name: "l2Families",
  identifier: "ensforge/l2Families",
  version: "1",
  dependsOn: [ensV1.ref, ensV2.ref, mocks.ref],
  inputs: sourceInputs(
    new URL("./l2Families.ts", import.meta.url),
    new URL("../Artifact.ts", import.meta.url),
    new URL("../../Accounts.ts", import.meta.url),
    new URL("../deployer.ts", import.meta.url),
    new URL("../l2Chains.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const { registry, publicResolver, nameWrapper } = ctx.modules.ensV1
    const owner = ctx.accounts.deployer.address
    const cheat = <A>(method: string, f: (client: DevnetClient) => Promise<A>) =>
      Effect.tryPromise({
        try: () => f(ctx.client),
        catch: (cause) =>
          new DevnetError.DevnetError({
            module: "l2Families",
            method,
            reason: new DevnetError.ViemFailed({ errorName: "CheatFailed", description: method, cause })
          })
      })

    const forwarder = yield* Artifact.deploy(ctx, {
      label: "l2Families.registryForwarder",
      name: "mocks/RegistryForwarder",
      args: [registry.address]
    })
    const forwarderCode = yield* cheat("getCode", (client) => client.getCode({ address: forwarder.address }))
    yield* ctx.etch({
      label: "l2Families.mainnetRegistry",
      abi: Abis.v1.ensRegistry,
      address: Deployments.mainnet.v1.contracts.registry,
      code: forwarderCode ?? "0x"
    })

    // `eth`'s owner, the BaseRegistrar, creates `namewrapper.eth`.
    const ethOwner = yield* cheat("owner", (client) =>
      client.readContract({
        address: registry.address,
        abi: Abis.v1.ensRegistry,
        functionName: "owner",
        args: [namehash("eth")]
      }))
    yield* cheat("impersonateAccount", (client) => client.impersonateAccount({ address: ethOwner }))
    yield* cheat(
      "setBalance",
      (client) => client.setBalance({ address: ethOwner, value: BigInt("10") ** BigInt("18") })
    )
    yield* ctx.send({
      account: ethOwner,
      to: registry.address,
      data: encodeFunctionData({
        abi: Abis.v1.ensRegistry,
        functionName: "setSubnodeRecord",
        args: [namehash("eth"), labelhash("namewrapper"), owner, publicResolver.address, BigInt("0")]
      })
    })
    yield* cheat("stopImpersonatingAccount", (client) => client.stopImpersonatingAccount({ address: ethOwner }))
    yield* ctx.send({
      to: publicResolver.address,
      data: encodeFunctionData({
        abi: Abis.v1.publicResolver,
        functionName: "setAddr",
        args: [namehash("namewrapper.eth"), nameWrapper.address]
      })
    })

    // CREATE from the deployer: these constructors make `msg.sender` the owner.
    const basenames = yield* Artifact.deploy(ctx, {
      label: "l2Families.basenames.l1Resolver",
      name: "basenames/L1Resolver",
      args: [unservedGateway, [Accounts.gatewaySigner.address], owner, publicResolver.address],
      salt: "none"
    })
    const linea = yield* Artifact.deploy(ctx, {
      label: "l2Families.linea.l1Resolver",
      name: "mocks/GatewayResolver",
      salt: "none"
    })
    const celonames = yield* Artifact.deploy(ctx, {
      label: "l2Families.celonames.l1Resolver",
      name: "celonames/L1Resolver",
      args: [[Accounts.gatewaySigner.address], [unservedGateway], "celo.eth", nameWrapper.address, registry.address],
      salt: "none"
    })
    const durin = yield* Artifact.deploy(ctx, {
      label: "l2Families.durin.l1Resolver",
      name: "durin/L1Resolver",
      abi: Abis.durin.l1Resolver,
      args: [unservedGateway, Accounts.gatewaySigner.address, owner],
      salt: "none"
    })

    const hybrid = (key: "current" | "previous") =>
      Artifact.deploy(ctx, {
        label: `l2Families.namespace.hybridResolver.${key}`,
        name: "namespace/NamespaceHybridResolver",
        abi: Abis.namespace.hybridResolver,
        args: [[Accounts.gatewaySigner.address], registry.address, nameWrapper.address, publicResolver.address],
        salt: "none"
      })
    const current = yield* hybrid("current")
    const previous = yield* hybrid("previous")
    for (const resolver of [current, previous]) {
      for (const resolutionType of Object.values(resolutionTypes)) {
        yield* ctx.write(resolver, "setResolutionUrls", [resolutionType, [unservedGateway]])
      }
    }

    const v2 = yield* Artifact.deploy(ctx, {
      label: "l2Families.namespace.hybridResolver.v2",
      name: "namespace/HybridResolverV2",
      abi: Abis.namespace.hybridResolverV2,
      args: [nameWrapper.address, ctx.modules.ensV2.rootRegistry.address, owner],
      salt: "none"
    })
    for (const route of Object.values(routes)) {
      yield* ctx.write(v2, "setRoute", [route, unservedGateway, Accounts.gatewaySigner.address])
    }

    const primaryNames = ctx.modules.mocks.resolvers.gateway.address
    for (const chainId of [l2Chains.base, l2Chains.optimism, l2Chains.linea]) {
      yield* ctx.send({
        account: Accounts.owner,
        to: registry.address,
        data: encodeFunctionData({
          abi: Abis.v1.ensRegistry,
          functionName: "setSubnodeRecord",
          args: [
            namehash("reverse"),
            labelhash((0x8000_0000 + chainId).toString(16)),
            Accounts.owner.address,
            primaryNames,
            BigInt("0")
          ]
        })
      })
    }

    const contracts: DevnetContracts.L2Families = {
      basenames,
      linea,
      celonames,
      durin,
      namespace: { current, previous, v2 }
    }

    return contracts
  })
})
