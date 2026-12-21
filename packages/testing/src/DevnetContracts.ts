/**
 * The contracts the ENS devnets deploy, as their setup modules expose them on a chain (`l1.ensV1`, `l1.ensV2`, …).
 * Each is a devnet `ContractRef`: an address, an ABI from `@ensforge/contracts` and a label for traces.
 *
 * @stability unstable
 * @since 1.3.0
 */
import type * as Abis from "@ensforge/contracts/Abis"
import type { ContractRef } from "devnet/effect"
import type { Abi } from "viem"

import type { L2Chain } from "./internal/l2Chains.ts"

/**
 * The ENSv1 contracts of an ENS devnet (`l1.ensV1`): the registry with its fallback and the 2017 registry, the root,
 * the `.eth` registrar and controllers, the NameWrapper, the resolvers of every generation, the reverse registrars,
 * the Universal Resolver and the DNS contracts.
 *
 * @stability unstable
 * @category contracts
 * @since 1.3.0
 */
export interface EnsV1 {
  readonly dnssec: {
    readonly algorithms: {
      readonly rsaSha1: ContractRef.ContractRef<Abi, "v1.dnssec.rsaSha1">
      readonly rsaSha256: ContractRef.ContractRef<Abi, "v1.dnssec.rsaSha256">
      readonly p256Sha256: ContractRef.ContractRef<Abi, "v1.dnssec.p256Sha256">
      readonly dummy: ContractRef.ContractRef<Abi, "v1.dnssec.dummyAlgorithm">
    }
    readonly digests: {
      readonly sha1: ContractRef.ContractRef<Abi, "v1.dnssec.sha1">
      readonly sha256: ContractRef.ContractRef<Abi, "v1.dnssec.sha256">
      readonly dummy: ContractRef.ContractRef<Abi, "v1.dnssec.dummyDigest">
    }
  }
  readonly publicSuffixList: ContractRef.ContractRef<Abi, "v1.publicSuffixList">
  readonly dnssecOracle: ContractRef.ContractRef<typeof Abis.v1.dnssecOracle, string>
  readonly offchainDnsResolver: ContractRef.ContractRef<typeof Abis.v1.offchainDnsResolver, string>
  readonly dnsRegistrar: ContractRef.ContractRef<Abi, string>
  readonly extendedDnsResolver: ContractRef.ContractRef<typeof Abis.v1.extendedDnsResolver, "v1.extendedDnsResolver">
  readonly previousDns: {
    readonly oracle: ContractRef.ContractRef<typeof Abis.v1.dnssecOracle, string>
    readonly offchainResolver: ContractRef.ContractRef<typeof Abis.v1.offchainDnsResolver, string>
    readonly registrar: ContractRef.ContractRef<Abi, string>
  } | null
  readonly baseRegistrar: ContractRef.ContractRef<typeof Abis.v1.baseRegistrar, "v1.baseRegistrar">
  readonly registrarSecurityController: ContractRef.ContractRef<Abi, "v1.registrarSecurityController">
  readonly ethResolver: ContractRef.ContractRef<Abi, "v1.ethResolver">
  readonly usdOracle: ContractRef.ContractRef<Abi, "v1.usdOracle">
  readonly priceOracle: ContractRef.ContractRef<typeof Abis.v1.exponentialPremiumPriceOracle, "v1.priceOracle">
  readonly legacyEthRegistrarController: ContractRef.ContractRef<Abi, "v1.legacyEthRegistrarController">
  readonly staticMetadataService: ContractRef.ContractRef<Abi, "v1.staticMetadataService">
  readonly nameWrapper: ContractRef.ContractRef<typeof Abis.v1.nameWrapper, "v1.nameWrapper">
  readonly wrappedEthRegistrarController: ContractRef.ContractRef<
    typeof Abis.v1.wrappedEthRegistrarController,
    "v1.wrappedEthRegistrarController"
  >
  readonly defaultReverseRegistrar: ContractRef.ContractRef<
    typeof Abis.v1.defaultReverseRegistrar,
    "v1.defaultReverseRegistrar"
  >
  readonly ethRegistrarController: ContractRef.ContractRef<
    typeof Abis.v1.ethRegistrarController,
    "v1.ethRegistrarController"
  >
  readonly bulkRenewal: ContractRef.ContractRef<typeof Abis.v1.staticBulkRenewal, "v1.bulkRenewal">
  readonly registry: ContractRef.ContractRef<typeof Abis.v1.ensRegistry, "v1.registry">
  readonly root: ContractRef.ContractRef<typeof Abis.v1.root, "v1.root">
  readonly rootSecurityController: ContractRef.ContractRef<Abi, "v1.rootSecurityController">
  readonly reverseRegistrar: ContractRef.ContractRef<typeof Abis.v1.reverseRegistrar, "v1.reverseRegistrar">
  readonly legacy: {
    readonly registry: ContractRef.ContractRef<typeof Abis.v1.ensRegistry, "v1.legacyRegistry">
    readonly reverseRegistrar2017: ContractRef.ContractRef<typeof Abis.v1.reverseRegistrar, "v1.reverseRegistrar2017">
    readonly defaultReverseResolver2017: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.defaultReverseResolver2017"
    >
    readonly publicResolver2017: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.publicResolver2017" | "v1.publicResolver2018" | "v1.publicResolver2019"
    >
    readonly publicResolver2018: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.publicResolver2017" | "v1.publicResolver2018" | "v1.publicResolver2019"
    >
    readonly publicResolver2019: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.publicResolver2017" | "v1.publicResolver2018" | "v1.publicResolver2019"
    >
    readonly publicResolver2020Jan: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.publicResolver2020Feb" | "v1.publicResolver2020Jan"
    >
    readonly publicResolver2020Feb: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.publicResolver2020Feb" | "v1.publicResolver2020Jan"
    >
    readonly reverseRegistrar2020: ContractRef.ContractRef<typeof Abis.v1.reverseRegistrar, "v1.reverseRegistrar2020">
    readonly defaultReverseResolver2020: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      "v1.defaultReverseResolver2020"
    >
  }
  readonly publicResolver: ContractRef.ContractRef<typeof Abis.v1.publicResolver, "v1.publicResolver">
  readonly defaultReverseResolver: ContractRef.ContractRef<Abi, "v1.defaultReverseResolver">
  readonly batchGatewayProvider: ContractRef.ContractRef<Abi, "v1.batchGatewayProvider">
  readonly universalResolver: ContractRef.ContractRef<typeof Abis.v1.universalResolver, "v1.universalResolver">
  readonly migrationHelper: ContractRef.ContractRef<typeof Abis.v1.migrationHelper, "v1.migrationHelper">
}

/**
 * The ENSv2 contracts of an ENS devnet (`l1.ensV2`), at contracts-v2 v2.0.2 on the network's builds: the registries,
 * resolvers, `.eth` registrar, migration controllers, HCA contracts, DNS resolvers and the Universal Resolver.
 *
 * @stability unstable
 * @category contracts
 * @since 1.3.0
 */
export interface EnsV2 {
  readonly unlockedMigrationController: ContractRef.ContractRef<
    typeof Abis.v2.unlockedMigrationController,
    "v2.unlockedMigrationController"
  >
  readonly wrapperRegistryImplementation:
    | ContractRef.ContractRef<Abi, "v2.wrapperRegistryImplementation">
    | ContractRef.ContractRef<typeof Abis.v2.wrapperRegistry, "v2.wrapperRegistryImplementation">
  readonly lockedMigrationControllerImplementation: ContractRef.ContractRef<
    typeof Abis.v2.lockedMigrationController,
    "v2.lockedMigrationControllerImplementation"
  >
  readonly lockedMigrationController: ContractRef.ContractRef<
    typeof Abis.v2.lockedMigrationController,
    "v2.lockedMigrationController"
  >
  readonly batchRegistrar: ContractRef.ContractRef<typeof Abis.v2.batchRegistrar, "v2.batchRegistrar">
  readonly permissionedResolverImplementation: ContractRef.ContractRef<
    typeof Abis.v2.permissionedResolver,
    "v2.permissionedResolverImplementation"
  >
  readonly userRegistryImplementation: ContractRef.ContractRef<
    typeof Abis.v2.userRegistry,
    "v2.userRegistryImplementation"
  >
  readonly previousUserRegistryImplementation:
    | ContractRef.ContractRef<typeof Abis.v2.userRegistry, "v2.previousUserRegistryImplementation">
    | null
  readonly graveyard: ContractRef.ContractRef<typeof Abis.v2.graveyard, "v2.graveyard">
  readonly publicResolver: ContractRef.ContractRef<typeof Abis.v2.publicResolver, "v2.publicResolver">
  readonly publicResolverSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet, "v2.publicResolverSet">
  readonly rentPriceOracle: ContractRef.ContractRef<typeof Abis.v2.standardRentPriceOracle, "v2.rentPriceOracle">
  readonly ethRegistrar: ContractRef.ContractRef<typeof Abis.v2.ethRegistrar, "v2.ethRegistrar">
  readonly ethRenewerV1: ContractRef.ContractRef<typeof Abis.v2.ethRenewerV1, "v2.ethRenewerV1">
  readonly contractNamerImplementation: ContractRef.ContractRef<
    typeof Abis.v2.contractNamer,
    "v2.contractNamerImplementation"
  >
  readonly contractNamer: ContractRef.ContractRef<typeof Abis.v2.contractNamer, "v2.contractNamer">
  readonly labelStore: ContractRef.ContractRef<typeof Abis.v2.labelStore, "v2.labelStore">
  readonly ensUriRenderer: ContractRef.ContractRef<typeof Abis.v2.ensUriRenderer, "v2.ensUriRenderer">
  readonly boxedEnsUriRenderer: ContractRef.ContractRef<typeof Abis.v2.boxedEnsUriRenderer, "v2.boxedEnsUriRenderer">
  readonly verifiableFactory: ContractRef.ContractRef<typeof Abis.v2.verifiableFactory, "v2.verifiableFactory">
  readonly userRegistryFactory:
    | ContractRef.ContractRef<typeof Abis.v2.verifiableFactory, "v2.userRegistryFactory">
    | ContractRef.ContractRef<typeof Abis.v2.verifiableFactory, "v2.verifiableFactory">
  readonly registryUpgradeSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet, "v2.registryUpgradeSet">
  readonly rootRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry, "v2.rootRegistry">
  readonly ethRegistry: ContractRef.ContractRef<typeof Abis.v2.permissionedRegistry, "v2.ethRegistry">
  readonly migrationHelper: ContractRef.ContractRef<typeof Abis.v2.migrationHelper, "v2.migrationHelper">
  readonly universalHelper: ContractRef.ContractRef<typeof Abis.v2.universalHelper, "v2.universalHelper">
  readonly universalResolverImplementation: ContractRef.ContractRef<
    typeof Abis.v2.universalResolver,
    "v2.universalResolverImplementation"
  >
  readonly universalResolverV1: ContractRef.ContractRef<typeof Abis.v2.universalResolverV1, "v2.universalResolverV1">
  readonly universalResolver: ContractRef.ContractRef<typeof Abis.v2.universalResolverProxy, "v2.universalResolver">
  readonly managedUniversalResolverProxy: ContractRef.ContractRef<
    typeof Abis.v2.universalResolverProxy,
    "v2.managedUniversalResolverProxy"
  >
  readonly ensV1Resolver: ContractRef.ContractRef<typeof Abis.v2.ensV1Resolver, "v2.ensV1Resolver">
  readonly ensV2Resolver: ContractRef.ContractRef<typeof Abis.v2.ensV2Resolver, "v2.ensV2Resolver">
  readonly dnsTxtResolver: ContractRef.ContractRef<typeof Abis.v2.dnsTxtResolver, "v2.dnsTxtResolver">
  readonly dnsAliasResolver: ContractRef.ContractRef<typeof Abis.v2.dnsAliasResolver, "v2.dnsAliasResolver">
  readonly dnssecGatewayProvider: ContractRef.ContractRef<
    typeof Abis.v2.dnssecGatewayProvider,
    "v2.dnssecGatewayProvider"
  >
  readonly dnsTldResolver: ContractRef.ContractRef<typeof Abis.v2.dnsTldResolver, "v2.dnsTldResolver">
  readonly legacyDnsTldResolver:
    | ContractRef.ContractRef<typeof Abis.v2.dnsTldResolver, "v2.legacyDnsTldResolver">
    | null
  readonly rootBatchRegistrar: ContractRef.ContractRef<typeof Abis.v2.batchRegistrar, "v2.rootBatchRegistrar">
  readonly temporaryDnsRegistrar: ContractRef.ContractRef<
    typeof Abis.v2.temporaryDnsRegistrar,
    "v2.temporaryDnsRegistrar"
  >
  readonly network: "mainnet" | "sepolia"
  readonly hca: {
    readonly entryPoint: `0x${string}`
    readonly intentExecutor: ContractRef.ContractRef<Abi, "hca.intentExecutor">
    readonly standaloneFactory: ContractRef.ContractRef<typeof Abis.v2.standaloneHcaFactory, "hca.standaloneFactory">
    readonly defaultReverseRegistrarAdapter: ContractRef.ContractRef<
      typeof Abis.v2.defaultReverseRegistrarAdapter,
      "v2.defaultReverseRegistrarAdapter"
    >
    readonly reverseRegistrarAdapter: ContractRef.ContractRef<
      typeof Abis.v2.reverseRegistrarAdapter,
      "v2.reverseRegistrarAdapter"
    >
    readonly ownerAndSessionValidator: ContractRef.ContractRef<
      typeof Abis.v2.hcaOwnerAndSessionValidator,
      "hca.ownerAndSessionValidator"
    >
    readonly upgradeSet: ContractRef.ContractRef<typeof Abis.v2.permissionedAddressSet, "hca.upgradeSet">
    readonly standaloneImplementation: ContractRef.ContractRef<
      typeof Abis.v2.standaloneSingleOwnerHca,
      "hca.standaloneImplementation"
    >
    readonly sessionHashes: ContractRef.ContractRef<Abi, "hca.sessionHashes">
  }
  readonly paymentTokens: {
    readonly usdc: `0x${string}`
    readonly dai: `0x${string}`
  }
}

/**
 * The L2 families' resolvers on Ethereum (`l1.l2Families`): the CCIP-Read resolvers of Basenames, Linea Names,
 * Celonames and Durin, and Namespace's hybrid resolvers.
 *
 * @stability unstable
 * @category contracts
 * @since 1.3.0
 */
export interface L2Families {
  readonly basenames: ContractRef.ContractRef<Abi, "l2Families.basenames.l1Resolver">
  readonly linea: ContractRef.ContractRef<Abi, "l2Families.linea.l1Resolver">
  readonly celonames: ContractRef.ContractRef<Abi, "l2Families.celonames.l1Resolver">
  readonly durin: ContractRef.ContractRef<typeof Abis.durin.l1Resolver, "l2Families.durin.l1Resolver">
  readonly namespace: {
    readonly current: ContractRef.ContractRef<
      typeof Abis.namespace.hybridResolver,
      "l2Families.namespace.hybridResolver.current" | "l2Families.namespace.hybridResolver.previous"
    >
    readonly previous: ContractRef.ContractRef<
      typeof Abis.namespace.hybridResolver,
      "l2Families.namespace.hybridResolver.current" | "l2Families.namespace.hybridResolver.previous"
    >
    readonly v2: ContractRef.ContractRef<
      typeof Abis.namespace.hybridResolverV2,
      "l2Families.namespace.hybridResolver.v2"
    >
  }
}

/**
 * The ENS contracts of an L2 chain of the `L2` devnet (`base.l2Namespaces`): ENS's L2 reverse registrar and each
 * family the chain runs. A family the chain does not run is `null`.
 *
 * @stability unstable
 * @category contracts
 * @since 1.3.0
 */
export interface L2Namespaces {
  readonly chain: "base" | "celo" | "linea" | "optimism"
  readonly reverseRegistrar:
    | ContractRef.ContractRef<typeof Abis.v1.l2ReverseRegistrar, `${L2Chain}.l2ReverseRegistrar`>
    | null
  readonly basenames: {
    readonly registry: ContractRef.ContractRef<
      typeof Abis.v1.ensRegistry,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly baseRegistrar: ContractRef.ContractRef<
      typeof Abis.basenames.baseRegistrar,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly resolver: ContractRef.ContractRef<typeof Abis.basenames.l2Resolver, `${L2Chain}.basenames.resolverProxy`>
    readonly legacyResolver: ContractRef.ContractRef<
      typeof Abis.basenames.l2Resolver,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
  } | null
  readonly durin: {
    readonly registryImplementation: ContractRef.ContractRef<
      typeof Abis.durin.l2Registry,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly factory: ContractRef.ContractRef<
      Abi,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
  } | null
  readonly namespace: {
    readonly emitter: ContractRef.ContractRef<
      Abi,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly nodeRegistryResolver: ContractRef.ContractRef<
      typeof Abis.namespace.nodeRegistryResolver,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly publicResolver: ContractRef.ContractRef<
      typeof Abis.namespace.namePublicResolver,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
  } | null
  readonly linea: {
    readonly registry: ContractRef.ContractRef<
      typeof Abis.v1.ensRegistry,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly baseRegistrar: ContractRef.ContractRef<
      Abi,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly nameWrapper: ContractRef.ContractRef<
      Abi,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
    readonly resolver: ContractRef.ContractRef<
      typeof Abis.v1.publicResolver,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
  } | null
  readonly celonames: {
    readonly registry: ContractRef.ContractRef<
      typeof Abis.celonames.registry,
      `base.${string}` | `celo.${string}` | `linea.${string}` | `optimism.${string}`
    >
  } | null
}

/**
 * The mock contracts of an ENS devnet (`l1.mocks`): resolvers with unusual behaviour (off-chain, CCIP-Read, legacy and
 * hostile), smart-contract wallets, an avatar token and misbehaving ERC-20 tokens.
 *
 * @stability unstable
 * @category contracts
 * @since 1.3.0
 */
export interface Mocks {
  readonly resolvers: {
    readonly shapeshift: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly offchain: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly extendedDns: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly legacyText: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly nonCcipAware: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly offchainWriter: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly gateway: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly offchainDatabase: ContractRef.ContractRef<Abi, "mocks.offchainDatabaseResolver">
  }
  readonly revertingRegistry: ContractRef.ContractRef<Abi, `mocks.${string}`>
  readonly hostile: {
    readonly revert: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly burnGas: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly returnLarge: ContractRef.ContractRef<Abi, `mocks.${string}`>
  }
  readonly avatarToken: ContractRef.ContractRef<Abi, `mocks.${string}`>
  readonly wallets: {
    readonly smartContractWallet: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly erc6492WalletFactory: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly ownable: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly contractNamer: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly erc1155Receiver: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly erc1155Rejecter: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly nameGriefer: ContractRef.ContractRef<Abi, `mocks.${string}`>
  }
  readonly tokens: {
    readonly blacklist: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly voidReturn: ContractRef.ContractRef<Abi, `mocks.${string}`>
    readonly falseReturn: ContractRef.ContractRef<Abi, `mocks.${string}`>
  }
}
