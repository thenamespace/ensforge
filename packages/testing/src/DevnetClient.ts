/**
 * An ensforge client wired to an ENS devnet chain: its deployment profile, its RPC, and no public RPC fallback.
 *
 * @stability unstable
 * @since 1.3.0
 */
import * as Deployments from "@ensforge/contracts/Deployments"
import type * as ConfigError from "@ensforge/sdk/ConfigError"
import * as EffectEnsforge from "@ensforge/sdk/effect/Ensforge"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import type { ContractRef } from "devnet/effect"
import type * as Layer from "effect/Layer"
import { type Chain as ViemChain, getContractAddress, http } from "viem"

import type * as DevnetContracts from "./DevnetContracts.ts"
import { l2Chains } from "./internal/l2Chains.ts"

/**
 * What `deployment` reads of an ENS devnet chain: the `l1` chain of `Mainnet`, `Sepolia`, `V1Live`, `L2` or `Indexed`.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface EnsChain {
  readonly chainId: number
  readonly ensV1: ContractRef.Rehydrated<DevnetContracts.EnsV1>
  readonly ensV2?: ContractRef.Rehydrated<DevnetContracts.EnsV2> | undefined
  readonly cutover?: unknown
}

/**
 * What `make` and `layer` read of an ENS devnet chain: its deployment and where to reach it.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Chain extends EnsChain {
  readonly chain: ViemChain
  readonly rpcUrl: string
  /** The L2 families' Ethereum resolvers, which `Mainnet` and `L2` deploy. */
  readonly l2Families?: ContractRef.Rehydrated<DevnetContracts.L2Families> | undefined
}

/**
 * The `l1` chain of the `L2` devnet, with the L2 families' Ethereum resolvers.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface L1WithFamilies {
  readonly chainId: number
  readonly l2Families: ContractRef.Rehydrated<DevnetContracts.L2Families>
}

/**
 * The L2 chains of the `L2` devnet, each with its families' contracts.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type L2Chains = {
  readonly [chain in keyof typeof l2Chains]: {
    readonly chainId: number
    readonly rpcUrl: string
    readonly l2Namespaces: ContractRef.Rehydrated<DevnetContracts.L2Namespaces>
  }
}

/**
 * The options of `options`, `make` and `layer`: the client's own options, which replace the devnet's, and `l2`.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Options extends Partial<Ensforge.Ensforge.Options> {
  /**
   * The L2 chains of the `L2` devnet: the deployment lists their namespaces and the client reads them. Needs `l1` to
   * be the `L2` devnet's.
   */
  readonly l2?: L2Chains | undefined
}

/**
 * The options of an ensforge client on devnet chain `l1`: the chain, a transport to its RPC, its deployment profile,
 * and no public RPC fallback, so a test never reaches a live network. With `l2`, the deployment lists the L2
 * namespaces and the client reads the L2 chains too. `options` adds to them, such as a signer, or replaces them.
 *
 * **Example** (A client that signs as Alice)
 *
 * ```ts
 * import { Ensforge } from "@ensforge/sdk"
 * import { Accounts, DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("signs as Alice", async ({ l1 }) => {
 *   const ens = Ensforge.make(DevnetClient.options(l1, { account: Accounts.alice }))
 * })
 * ```
 *
 * @stability unstable
 * @category options
 * @since 1.3.0
 */
export const options = (l1: Chain, options?: Options): Ensforge.Ensforge.Options => {
  const { l2, ...client } = options ?? {}
  const transports = Object.fromEntries([
    [l1.chainId, http(l1.rpcUrl)],
    ...Object.values(l2 ?? {}).map((chain) => [chain.chainId, http(chain.rpcUrl)])
  ])
  if (l2 !== undefined && l1.l2Families === undefined) {
    throw new Error("DevnetClient: `l2` needs a chain with the L2 families' resolvers, such as the L2 devnet's `l1`")
  }
  const listed = l2 === undefined || l1.l2Families === undefined
    ? undefined
    : namespaces({ chainId: l1.chainId, l2Families: l1.l2Families }, l2)

  return { chain: l1.chain, transports, deployment: deployment(l1, listed), publicRpc: false, ...client }
}

/**
 * An ensforge client (Promise API) on devnet chain `l1`; see `options`.
 *
 * **Example** (Read a fixture's state in a Vitest test)
 *
 * ```ts
 * import { Name } from "@ensforge/sdk"
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import { expect } from "vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("reads an unwrapped name", async ({ l1 }) => {
 *   const fixture = await l1.fixtures.byId("v1.unwrapped")
 *
 *   const state = await Name.get(DevnetClient.make(l1), { name: fixture.name })
 *
 *   expect(state.kind).toBe("v1-unwrapped")
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const make = (l1: Chain, client?: Options): Ensforge.Ensforge => Ensforge.make(options(l1, client))

/**
 * A layer of the ensforge client (Effect API) on devnet chain `l1`; see `options`.
 *
 * **Example** (Read a fixture's state with `@effect/vitest`)
 *
 * ```ts
 * import { assert } from "@effect/vitest"
 * import { Name } from "@ensforge/sdk/effect"
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { Devnet } from "devnet/effect"
 * import { DevnetTest } from "devnet/vitest/effect"
 * import * as Effect from "effect/Effect"
 *
 * DevnetTest.layer(EnsDevnet.Mainnet)("names", (it) => {
 *   it.effect("reads an unwrapped name", () =>
 *     Effect.gen(function*() {
 *       const l1 = yield* Devnet.chain(EnsDevnet.Mainnet, "l1")
 *       const fixture = yield* l1.fixtures.byId("v1.unwrapped")
 *
 *       const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(DevnetClient.layer(l1)))
 *
 *       assert.strictEqual(state.kind, "v1-unwrapped")
 *     }))
 * })
 * ```
 *
 * @stability unstable
 * @category layers
 * @since 1.3.0
 */
export const layer = (
  l1: Chain,
  client?: Options
): Layer.Layer<EffectEnsforge.Ensforge, ConfigError.ConfigError> => EffectEnsforge.layer(options(l1, client))

const ninetyDays = 90 * 86_400

/**
 * The L2 namespaces of the `L2` devnet, in `@ensforge/contracts`' shape: the families' Ethereum resolvers on `l1`
 * and their contracts on each L2 chain. Grace periods are mainnet's.
 *
 * **Example** (The namespaces of the L2 devnet)
 *
 * ```ts
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { Devnet } from "devnet/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(EnsDevnet.L2, "l1")
 *   const base = yield* Devnet.chain(EnsDevnet.L2, "base")
 *   const optimism = yield* Devnet.chain(EnsDevnet.L2, "optimism")
 *   const linea = yield* Devnet.chain(EnsDevnet.L2, "linea")
 *   const celo = yield* Devnet.chain(EnsDevnet.L2, "celo")
 *
 *   return DevnetClient.namespaces(l1, { base, optimism, linea, celo })
 * })
 * ```
 *
 * @stability unstable
 * @category deployments
 * @since 1.3.0
 */
export const namespaces = (l1: L1WithFamilies, l2: L2Chains): Deployments.Namespaces => {
  const { chainId: ensChainId, l2Families: families } = l1
  const deployed = <A>(family: A | null, what: string): A => {
    if (family === null) throw new Error(`the L2 devnet has no ${what}`)

    return family
  }
  const basenames = deployed(l2.base.l2Namespaces.basenames, "Basenames on base")
  const linea = deployed(l2.linea.l2Namespaces.linea, "Linea Names on linea")
  const celonames = deployed(l2.celo.l2Namespaces.celonames, "Celonames on celo")
  const durin = deployed(l2.base.l2Namespaces.durin, "Durin on base")
  const namespace = {
    base: deployed(l2.base.l2Namespaces.namespace, "Namespace on base"),
    optimism: deployed(l2.optimism.l2Namespaces.namespace, "Namespace on optimism")
  }

  return {
    basenames: {
      parent: "base.eth",
      ensChainId,
      chainId: l2Chains.base,
      l1Resolver: families.basenames.address,
      gracePeriod: ninetyDays,
      contracts: {
        registry: basenames.registry.address,
        baseRegistrar: basenames.baseRegistrar.address,
        resolver: basenames.resolver.address,
        legacyResolver: basenames.legacyResolver.address
      }
    },
    linea: {
      parent: "linea.eth",
      ensChainId,
      chainId: l2Chains.linea,
      l1Resolver: families.linea.address,
      gracePeriod: ninetyDays,
      contracts: {
        registry: linea.registry.address,
        baseRegistrar: linea.baseRegistrar.address,
        nameWrapper: linea.nameWrapper.address,
        resolver: linea.resolver.address
      }
    },
    celonames: {
      parent: "celo.eth",
      ensChainId,
      chainId: l2Chains.celo,
      l1Resolver: families.celonames.address,
      gracePeriod: 0,
      contracts: { registry: celonames.registry.address }
    },
    durin: {
      ensChainId,
      l1Resolver: families.durin.address,
      factory: durin.factory.address,
      registryImplementation: durin.registryImplementation.address,
      chainIds: [l2Chains.base]
    },
    namespace: {
      ensChainId,
      hybridResolvers: {
        current: families.namespace.current.address,
        previous: families.namespace.previous.address,
        v2: families.namespace.v2.address
      },
      routes: { 2: l2Chains.base, 3: l2Chains.optimism },
      chains: {
        [l2Chains.base]: {
          nodeRegistryResolver: namespace.base.nodeRegistryResolver.address,
          publicResolver: namespace.base.publicResolver.address
        },
        [l2Chains.optimism]: {
          nodeRegistryResolver: namespace.optimism.nodeRegistryResolver.address,
          publicResolver: namespace.optimism.publicResolver.address
        }
      }
    }
  }
}

/**
 * The deployment profile of an ENS devnet chain, in `@ensforge/contracts`' shape, for an ensforge client on it.
 *
 * **Details**
 *
 * ENSv1 is `legacy` once the ENSv2 launch ran (`cutover`). With ENSv2, the public Universal Resolver proxy resolves
 * both protocols, as on mainnet. ENSv2 runs its network's builds, so it has that network's capabilities. With
 * `namespaces`, the profile lists the L2 namespaces it resolves.
 *
 * **Example** (The profile of the Mainnet devnet)
 *
 * ```ts
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import { expect } from "vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("the devnet runs ENSv2", async ({ l1 }) => {
 *   expect(DevnetClient.deployment(l1).v2?.status).toBe("active")
 * })
 * ```
 *
 * @stability unstable
 * @category deployments
 * @since 1.3.0
 */
export const deployment = (chain: EnsChain, namespaces?: Deployments.Namespaces): Deployments.Profile => {
  const { chainId, ensV1: v1, ensV2: v2 } = chain
  const listed = namespaces === undefined ? {} : { namespaces }

  const v1Deployment: Deployments.V1 = {
    id: "devnet-v1",
    chainId,
    protocol: "v1",
    status: chain.cutover === undefined ? "active" : "legacy",
    contracts: {
      registry: v1.registry.address,
      root: v1.root.address,
      baseRegistrar: v1.baseRegistrar.address,
      ethRegistrarController: v1.ethRegistrarController.address,
      wrappedEthRegistrarController: v1.wrappedEthRegistrarController.address,
      bulkRenewal: v1.bulkRenewal.address,
      priceOracle: v1.priceOracle.address,
      nameWrapper: v1.nameWrapper.address,
      publicResolver: v1.publicResolver.address,
      universalResolver: (v2?.universalResolver ?? v1.universalResolver).address,
      reverseRegistrar: v1.reverseRegistrar.address,
      defaultReverseRegistrar: v1.defaultReverseRegistrar.address,
      dnsRegistrar: v1.dnsRegistrar.address,
      dnssecOracle: v1.dnssecOracle.address,
      offchainDnsResolver: v1.offchainDnsResolver.address
    },
    // The older generations run at their mainnet addresses, newest first as in the mainnet profile, which also
    // lists the 2022 resolver the devnet lacks.
    legacyPublicResolvers: [v1.legacy.publicResolver2020Feb.address, v1.legacy.publicResolver2020Jan.address],
    frozenPublicResolvers: [
      v1.legacy.publicResolver2019.address,
      v1.legacy.publicResolver2017.address,
      v1.legacy.publicResolver2018.address
    ]
  }
  if (v2 === undefined) {
    return { name: "devnet", chainId, v1: v1Deployment, ...listed }
  }

  // Each VerifiableFactory creates its proxy logic in its constructor, as its first contract.
  const factory = (address: typeof v2.verifiableFactory.address) => ({
    address,
    proxyLogic: getContractAddress({ from: address, nonce: BigInt("1") })
  })
  const resolvers = factory(v2.verifiableFactory.address)

  return {
    name: "devnet",
    chainId,
    ...listed,
    v1: v1Deployment,
    v2: {
      id: "devnet-v2",
      chainId,
      protocol: "v2",
      status: "active",
      contracts: {
        universalResolver: v2.universalResolver.address,
        universalHelper: v2.universalHelper.address,
        rootRegistry: v2.rootRegistry.address,
        ethRegistry: v2.ethRegistry.address,
        ethRegistrar: v2.ethRegistrar.address,
        rentPriceOracle: v2.rentPriceOracle.address,
        ensV2Resolver: v2.ensV2Resolver.address,
        publicResolver: v2.publicResolver.address,
        verifiableFactory: v2.verifiableFactory.address,
        labelStore: v2.labelStore.address,
        contractNamer: v2.contractNamer.address,
        reverseRegistrarAdapter: v2.hca.reverseRegistrarAdapter.address,
        defaultReverseRegistrarAdapter: v2.hca.defaultReverseRegistrarAdapter.address
      },
      implementations: {
        universalResolver: v2.universalResolverImplementation.address,
        universalResolverV1: v2.universalResolverV1.address,
        permissionedResolver: v2.permissionedResolverImplementation.address,
        userRegistry: v2.userRegistryImplementation.address,
        wrapperRegistry: v2.wrapperRegistryImplementation.address,
        contractNamer: v2.contractNamerImplementation.address
      },
      earlierImplementations: {
        userRegistry: v2.previousUserRegistryImplementation === null
          ? []
          : [{ address: v2.previousUserRegistryImplementation.address, acceptsAnyUpgrade: false }]
      },
      migration: {
        ensV1Resolver: v2.ensV1Resolver.address,
        ethRenewerV1: v2.ethRenewerV1.address,
        unlockedMigrationController: v2.unlockedMigrationController.address,
        lockedMigrationController: v2.lockedMigrationController.address,
        migrationHelper: v2.migrationHelper.address,
        graveyard: v2.graveyard.address,
        publicResolverSet: v2.publicResolverSet.address,
        registryUpgradeSet: v2.registryUpgradeSet.address
      },
      infrastructure: {
        ensUriRenderer: v2.ensUriRenderer.address,
        boxedEnsUriRenderer: v2.boxedEnsUriRenderer.address,
        managedUniversalResolverProxy: v2.managedUniversalResolverProxy.address,
        batchRegistrar: v2.batchRegistrar.address,
        rootBatchRegistrar: v2.rootBatchRegistrar.address
      },
      dns: {
        tldResolver: v2.dnsTldResolver.address,
        ...(v2.legacyDnsTldResolver === null ? {} : { legacyTldResolver: v2.legacyDnsTldResolver.address }),
        aliasResolver: v2.dnsAliasResolver.address,
        txtResolver: v2.dnsTxtResolver.address,
        gatewayProvider: v2.dnssecGatewayProvider.address,
        temporaryRegistrar: v2.temporaryDnsRegistrar.address
      },
      hca: {
        ownerAndSessionValidator: v2.hca.ownerAndSessionValidator.address,
        upgradeSet: v2.hca.upgradeSet.address,
        standaloneFactory: v2.hca.standaloneFactory.address,
        standaloneImplementation: v2.hca.standaloneImplementation.address,
        entryPoint: v2.hca.entryPoint,
        intentExecutor: v2.hca.intentExecutor.address,
        gasRefundPaymaster: v2.hca.intentExecutor.address
      },
      paymentTokens: v2.paymentTokens,
      verifiableFactories: {
        resolvers,
        userRegistries: factory(v2.userRegistryFactory.address),
        hcas: resolvers,
        wrapperRegistry: resolvers.address,
        lockedMigrationController: resolvers.address,
        hcaOwnerAndSessionValidator: resolvers.address
      },
      capabilities: v2.network === "sepolia" ? Deployments.sepolia.v2.capabilities : Deployments.mainnet.v2.capabilities
    }
  }
}
