import * as Deployments from "@ensforge/contracts/Deployments"
import * as ConfigError from "@ensforge/sdk/ConfigError"
import * as Result from "effect/Result"
import { getContractAddress } from "viem"

import type { EnsChain, L1WithFamilies, L2Chains } from "../DevnetClient.ts"
import { l2Chains } from "./l2Chains.ts"

const ninetyDays = 90 * 86_400

/**
 * The L2 namespaces of the `L2` devnet. Fails when a chain passed for an L2 lacks a family that L2 runs.
 */
export const namespaces = (
  l1: L1WithFamilies,
  l2: L2Chains
): Result.Result<Deployments.Namespaces, ConfigError.ConfigError> => {
  const { chainId: ensChainId, l2Families: families } = l1
  const basenames = l2.base.l2Namespaces.basenames
  const linea = l2.linea.l2Namespaces.linea
  const celonames = l2.celo.l2Namespaces.celonames
  const durin = l2.base.l2Namespaces.durin
  const namespace = { base: l2.base.l2Namespaces.namespace, optimism: l2.optimism.l2Namespaces.namespace }
  if (
    basenames === null || linea === null || celonames === null || durin === null || namespace.base === null
    || namespace.optimism === null
  ) {
    const deployed = {
      "Basenames on base": basenames,
      "Linea Names on linea": linea,
      "Celonames on celo": celonames,
      "Durin on base": durin,
      "Namespace on base": namespace.base,
      "Namespace on optimism": namespace.optimism
    }
    const issues = Object.entries(deployed).flatMap(([family, contracts]) =>
      contracts === null ? [`the L2 devnet has no ${family}`] : []
    )

    return Result.fail(new ConfigError.ConfigError({ reason: new ConfigError.InvalidDeployment({ issues }) }))
  }

  return Result.succeed({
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
  })
}

/**
 * The deployment profile of an ENS devnet chain, with the L2 `namespaces` it resolves when given.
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
