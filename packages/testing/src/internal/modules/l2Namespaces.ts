import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import { DevnetError, SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import { type Abi, type Address, bytesToHex, encodeFunctionData, labelhash, namehash, zeroHash } from "viem"
import { packetToBytes } from "viem/ens"

import * as Accounts from "../../Accounts.ts"
import type * as DevnetContracts from "../../DevnetContracts.ts"
import * as Artifact from "../Artifact.ts"
import type { Factory } from "../factory.ts"
import { sourceInputs } from "../inputs.ts"
import { type L2Chain, l2Chains } from "../l2Chains.ts"

const placeholderUri = "https://ensforge.invalid"

/**
 * Each L2 chain's ENS contracts, as deployed on Base, OP Mainnet, Linea and Celo: ENS's `L2ReverseRegistrar` at its
 * mainnet address (Celo has none), Basenames, Durin and Namespace on Base, Namespace on OP Mainnet, Linea Names on
 * Linea and Celonames on Celo. A family the chain does not run is `null`.
 *
 * `Accounts.owner` owns every contract and is every registrar's controller, so fixtures register as the default
 * sender. The ENS-style registries keep their roots with the module's deployer.
 */
export const l2Namespaces: Factory<"l2Namespaces", {}, DevnetContracts.L2Namespaces, {}, never, unknown, unknown> =
  SetupModule.define()({
    name: "l2Namespaces",
    identifier: "ensforge/l2Namespaces",
    version: "1",
    inputs: sourceInputs(
      new URL("./l2Namespaces.ts", import.meta.url),
      new URL("../Artifact.ts", import.meta.url),
      new URL("../../Accounts.ts", import.meta.url),
      new URL("../deployer.ts", import.meta.url),
      new URL("../l2Chains.ts", import.meta.url)
    ),
    setup: Effect.fnUntraced(function*(ctx) {
      const { chainId } = ctx.chain
      const chain = (Object.keys(l2Chains) as Array<L2Chain>).find((key) => l2Chains[key] === chainId)
      if (chain === undefined) {
        return yield* new DevnetError.DevnetError({
          module: "l2Namespaces",
          method: "setup",
          reason: new DevnetError.ViemFailed({
            errorName: "UnknownChain",
            description: `chain ${chainId} runs no L2 namespace`,
            cause: undefined
          })
        })
      }

      const deployer = ctx.accounts.deployer.address
      const owner = Accounts.owner.address
      // CREATE from the deployer: most of these constructors make `msg.sender` the owner.
      const deploy = <const abi extends Abi = Abi>(
        label: string,
        name: string,
        params: { readonly abi?: abi; readonly args?: ReadonlyArray<unknown> } = {}
      ) =>
        Artifact.deploy(ctx, {
          label: `${chain}.${label}`,
          name,
          abi: params.abi,
          args: params.args as never,
          salt: "none"
        })
      const send = (to: Address, abi: Abi, functionName: string, args: ReadonlyArray<unknown>) =>
        ctx.send({ to, data: encodeFunctionData({ abi, functionName, args } as never) })
      const handOver = (contract: { readonly address: Address; readonly abi: Abi }) =>
        send(contract.address, contract.abi, "transferOwnership", [owner])

      // The root, `eth` and `addr.reverse` of an ENS-style registry, owned as its resolvers' constructors expect: they
      // claim their reverse record.
      const registryRoots = Effect.fnUntraced(function*(family: string, registry: Address) {
        yield* send(registry, Abis.v1.ensRegistry, "setSubnodeOwner", [zeroHash, labelhash("eth"), deployer])
        yield* send(registry, Abis.v1.ensRegistry, "setSubnodeOwner", [zeroHash, labelhash("reverse"), deployer])
        const reverseRegistrar = yield* deploy(`${family}.reverseRegistrar`, "v1/ReverseRegistrar", {
          args: [registry]
        })
        yield* send(registry, Abis.v1.ensRegistry, "setSubnodeOwner", [
          namehash("reverse"),
          labelhash("addr"),
          reverseRegistrar.address
        ])

        return reverseRegistrar
      })

      const reverseRegistrar = chain === "celo" ? null : yield* Effect.gen(function*() {
        const deployed = yield* deploy("l2ReverseRegistrarDeployment", "v1/L2ReverseRegistrar", {
          args: [BigInt("2147483648") | BigInt(chainId)]
        })
        const code = yield* Effect.tryPromise({
          try: () => ctx.client.getCode({ address: deployed.address }),
          catch: (cause) =>
            new DevnetError.DevnetError({
              module: "l2Namespaces",
              method: "getCode",
              reason: new DevnetError.ViemFailed({ errorName: "ReadFailed", description: "getCode", cause })
            })
        })

        // The coin type is immutable, so the code alone makes the registrar.
        return yield* ctx.etch({
          label: `${chain}.l2ReverseRegistrar`,
          abi: Abis.v1.l2ReverseRegistrar,
          address: Deployments.l2ReverseRegistrars[l2Chains.base],
          code: code ?? "0x"
        })
      })

      const basenames = chain !== "base" ? null : yield* Effect.gen(function*() {
        const registry = yield* deploy("basenames.registry", "basenames/Registry", {
          abi: Abis.v1.ensRegistry,
          args: [deployer]
        })
        const reverse = yield* registryRoots("basenames", registry.address)
        const baseRegistrar = yield* deploy("basenames.baseRegistrar", "basenames/BaseRegistrar", {
          abi: Abis.basenames.baseRegistrar,
          args: [registry.address, deployer, namehash("base.eth"), `${placeholderUri}/basenames/`, placeholderUri]
        })
        yield* send(registry.address, Abis.v1.ensRegistry, "setSubnodeOwner", [
          namehash("eth"),
          labelhash("base"),
          baseRegistrar.address
        ])
        yield* send(baseRegistrar.address, baseRegistrar.abi, "addController", [owner])
        yield* handOver(baseRegistrar)

        const resolverArgs = [registry.address, owner, reverse.address, owner]
        const legacyResolver = yield* deploy("basenames.legacyResolver", "basenames/L2Resolver", {
          abi: Abis.basenames.l2Resolver,
          args: resolverArgs
        })
        const implementation = yield* deploy("basenames.resolverImplementation", "basenames/UpgradeableL2Resolver")
        const proxy = yield* deploy("basenames.resolver", "basenames/TransparentUpgradeableProxy", {
          args: [
            implementation.address,
            owner,
            encodeFunctionData({ abi: implementation.abi, functionName: "initialize", args: resolverArgs })
          ]
        })

        const resolver = yield* ctx.at({
          label: `${chain}.basenames.resolverProxy`,
          abi: Abis.basenames.l2Resolver,
          address: proxy.address
        })

        return { registry, baseRegistrar, resolver, legacyResolver }
      })

      const durin = chain !== "base" ? null : yield* Effect.gen(function*() {
        const registryImplementation = yield* deploy("durin.registryImplementation", "durin/L2Registry", {
          abi: Abis.durin.l2Registry
        })
        const factory = yield* deploy("durin.factory", "durin/L2RegistryFactory", {
          args: [registryImplementation.address]
        })

        return { registryImplementation, factory }
      })

      const namespace = chain !== "base" && chain !== "optimism" ? null : yield* Effect.gen(function*() {
        const emitter = yield* deploy("namespace.emitter", "namespace/RegistryEmitter")
        const nodeRegistryResolver = yield* deploy("namespace.nodeRegistryResolver", "namespace/NodeRegistryResolver", {
          abi: Abis.namespace.nodeRegistryResolver
        })
        const publicResolver = yield* deploy("namespace.publicResolver", "namespace/NamePublicResolver", {
          abi: Abis.namespace.namePublicResolver,
          args: [nodeRegistryResolver.address]
        })
        // The owner acts as Namespace's controller: it registers names and records registries.
        for (const contract of [emitter, nodeRegistryResolver]) {
          yield* send(contract.address, contract.abi, "setController", [owner, true])
          yield* handOver(contract)
        }

        return { emitter, nodeRegistryResolver, publicResolver }
      })

      const linea = chain !== "linea" ? null : yield* Effect.gen(function*() {
        const registry = yield* deploy("linea.registry", "linea/ENSRegistry", { abi: Abis.v1.ensRegistry })
        const reverse = yield* registryRoots("linea", registry.address)
        const baseRegistrar = yield* deploy("linea.baseRegistrar", "linea/BaseRegistrarImplementation", {
          args: [registry.address, namehash("linea.eth")]
        })
        yield* send(registry.address, Abis.v1.ensRegistry, "setSubnodeOwner", [
          namehash("eth"),
          labelhash("linea"),
          baseRegistrar.address
        ])
        const metadata = yield* deploy("linea.metadata", "linea/StaticMetadataService", {
          args: [`${placeholderUri}/linea/`]
        })
        const nameWrapper = yield* deploy("linea.nameWrapper", "linea/NameWrapper", {
          args: [
            registry.address,
            baseRegistrar.address,
            metadata.address,
            namehash("linea.eth"),
            bytesToHex(packetToBytes("linea.eth"))
          ]
        })
        yield* send(baseRegistrar.address, baseRegistrar.abi, "addController", [nameWrapper.address])
        yield* send(nameWrapper.address, nameWrapper.abi, "setController", [owner, true])
        yield* handOver(baseRegistrar)
        yield* handOver(nameWrapper)
        const resolver = yield* deploy("linea.resolver", "linea/PublicResolver", {
          abi: Abis.v1.publicResolver,
          args: [registry.address, nameWrapper.address, owner, reverse.address]
        })

        return { registry, baseRegistrar, nameWrapper, resolver }
      })

      const celonames = chain !== "celo" ? null : yield* Effect.gen(function*() {
        const registry = yield* deploy("celonames.registry", "celonames/CeloNames", {
          abi: Abis.celonames.registry,
          args: ["Celo Names", "CENS", "celo.eth", namehash("celo.eth"), `${placeholderUri}/celo/`]
        })
        yield* send(registry.address, registry.abi, "setRegistrar", [owner, true])
        yield* handOver(registry)

        return { registry }
      })

      const contracts: DevnetContracts.L2Namespaces = {
        chain,
        reverseRegistrar,
        basenames,
        durin,
        namespace,
        linea,
        celonames
      }

      return contracts
    })
  })
