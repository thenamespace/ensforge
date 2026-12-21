import type { Address } from "viem"

import type { Namespaces } from "./namespaceTypes.ts"

/**
 * Lifecycle of a deployment: `active` is the current protocol on that chain, `legacy` is kept for
 * compatibility and migration, `beta` is not yet recommended for production names.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Status = "active" | "beta" | "legacy"

/**
 * Where the addresses of a deployment come from.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Provenance {
  /** Source repository of the deployed contracts. */
  readonly repository: string
  /** Release tag the addresses were taken from, e.g. `v1.0.1`. */
  readonly release: string
  /** Commit of the release tag. */
  readonly commit: string
  /**
   * Compiler builds of the live contracts. ENSv2 networks mix builds because contracts were
   * redeployed individually; `overrides` maps contracts-v2 deployment names to their build.
   */
  readonly builds?: {
    readonly default: string
    readonly overrides: { readonly [name: string]: string }
  }
  /** Human-readable deployment documentation. */
  readonly documentation?: string
}

/**
 * ENSv1 contract addresses.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V1Contracts {
  /** ENS registry. */
  readonly registry: Address
  /** Owner of the root node. Its controllers, such as the DNS registrar, can take top-level names. */
  readonly root: Address
  /** `.eth` ERC-721 registrar. */
  readonly baseRegistrar: Address
  /** Current `.eth` registrar controller. */
  readonly ethRegistrarController: Address
  /** Previous `.eth` controller that registers names directly into the NameWrapper. */
  readonly wrappedEthRegistrarController?: Address
  /** Batch renewal helper. */
  readonly bulkRenewal: Address
  /** `.eth` rent price oracle. */
  readonly priceOracle: Address
  /** NameWrapper (ERC-1155 wrapped names and fuses). */
  readonly nameWrapper: Address
  /** Current public resolver. */
  readonly publicResolver: Address
  /** Universal Resolver proxy. */
  readonly universalResolver: Address
  /** Reverse registrar for `addr.reverse`. */
  readonly reverseRegistrar: Address
  /** Reverse registrar for `default.reverse`. */
  readonly defaultReverseRegistrar: Address
  /**
   * Resolver of `reverse`, which answers `default.reverse` names: one address with `name`, many at once with
   * `resolveNames`.
   */
  readonly defaultReverseResolver?: Address
  /** DNSSEC registrar for DNS names. */
  readonly dnsRegistrar: Address
  /** DNSSEC oracle. */
  readonly dnssecOracle: Address
  /** Off-chain DNS resolver (gasless DNSSEC). */
  readonly offchainDnsResolver: Address
}

/**
 * An ENSv1 deployment.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V1 {
  /** Stable identifier, e.g. `mainnet-v1`. */
  readonly id: string
  readonly chainId: number
  readonly protocol: "v1"
  readonly status: Status
  readonly contracts: V1Contracts
  /**
   * Earlier ENS PublicResolver generations, still used by many names. They authorize writes the
   * same way, through the current registry. Newest first; `contracts.publicResolver` is not listed.
   */
  readonly legacyPublicResolvers?: ReadonlyArray<Address>
  /**
   * ENS PublicResolvers bound to the registry that ENS replaced in 2020. Their records can be read
   * but no longer changed; the oldest store raw `content` instead of `contenthash`.
   */
  readonly frozenPublicResolvers?: ReadonlyArray<Address>
  /**
   * ENS's ExtendedDNSResolver builds, which a gasless DNS name names in its `ENS1` TXT record. The first is the one
   * ENS publishes as `dnsname.ens.eth` and its apps tell names to use.
   */
  readonly extendedDnsResolvers?: ReadonlyArray<Address>
  readonly provenance?: Provenance
}

/**
 * ENSv2 entry points that applications call directly.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Contracts {
  /** Public Universal Resolver proxy (`0xeeee…eeee` on mainnet and Sepolia). */
  readonly universalResolver: Address
  /** Batched read helper for registries, resolvers and names. */
  readonly universalHelper: Address
  /** Root registry holding top-level names. */
  readonly rootRegistry: Address
  /** Registry holding second-level `.eth` names. */
  readonly ethRegistry: Address
  /** Commit-reveal `.eth` registrar. */
  readonly ethRegistrar: Address
  /** `.eth` rent price oracle. */
  readonly rentPriceOracle: Address
  /** Resolver that resolves through the ENSv2 registry tree. */
  readonly ensV2Resolver: Address
  /** Shared public resolver. */
  readonly publicResolver: Address
  /**
   * The VerifiableFactory of the deployment records, which the ENSv2 contracts deploy their proxies through. See
   * `V2.verifiableFactories` for the factory each kind of proxy comes from.
   */
  readonly verifiableFactory: Address
  /** Label hash to label store. */
  readonly labelStore: Address
  /** Reverse-name setter for ENSv2 contracts (proxy). */
  readonly contractNamer: Address
  /** Ethereum primary name adapter. */
  readonly reverseRegistrarAdapter: Address
  /** Default (chain-independent) primary name adapter. */
  readonly defaultReverseRegistrarAdapter: Address
}

/**
 * ENSv2 implementation contracts that proxies and factory deployments point to.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Implementations {
  /** Universal Resolver implementation behind the managed proxy. */
  readonly universalResolver: Address
  /** ENSv1-only Universal Resolver implementation kept as a fallback target. */
  readonly universalResolverV1?: Address
  /** PermissionedResolver implementation for factory-deployed resolvers. */
  readonly permissionedResolver: Address
  /** UserRegistry implementation for factory-deployed subname registries. */
  readonly userRegistry: Address
  /** WrapperRegistry implementation for migrated NameWrapper names. */
  readonly wrapperRegistry: Address
  /** ContractNamer implementation. */
  readonly contractNamer: Address
}

/**
 * An implementation ENS deployed before the one `V2Implementations` names. Registries created on it still run it:
 * the latest implementation accepts no upgrade from it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface EarlierImplementation {
  readonly address: Address
  /**
   * Its `canUpgradeFrom` accepts every previous implementation (contracts-v2 before #487). A registry on it can run
   * other code and upgrade back, so the implementation it runs proves nothing about what it ran. The ENS Explorer
   * refuses to verify such registries.
   */
  readonly acceptsAnyUpgrade: boolean
}

/**
 * Implementations ENS deployed before the ones `V2Implementations` names.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2EarlierImplementations {
  readonly userRegistry: ReadonlyArray<EarlierImplementation>
}

/**
 * ENSv1 to ENSv2 migration contracts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Migration {
  /** Resolver that forwards unmigrated names to ENSv1. */
  readonly ensV1Resolver: Address
  /** Renewal controller for unmigrated ENSv1 `.eth` names. */
  readonly ethRenewerV1: Address
  /** Migration controller for unlocked names. */
  readonly unlockedMigrationController: Address
  /** Migration controller for locked NameWrapper names (a proxy). */
  readonly lockedMigrationController: Address
  /** Batched migration helper. */
  readonly migrationHelper: Address
  /** Holder of retired ENSv1 tokens. */
  readonly graveyard: Address
  /** Set of resolvers treated as public resolvers during migration. */
  readonly publicResolverSet: Address
  /** Set of registry implementations user registries may upgrade to. */
  readonly registryUpgradeSet: Address
}

/**
 * ENSv2 supporting infrastructure.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Infrastructure {
  /** Static token URI renderer. */
  readonly ensUriRenderer?: Address
  /** Token URI renderer for boxed registries. */
  readonly boxedEnsUriRenderer?: Address
  /** ENS-managed Universal Resolver proxy behind the public proxy. */
  readonly managedUniversalResolverProxy?: Address
  /** Batch registration helper for `.eth`. */
  readonly batchRegistrar: Address
  /** Batch registration helper for the root registry. */
  readonly rootBatchRegistrar: Address
}

/**
 * ENSv2 DNS integration contracts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Dns {
  /** Resolver for DNS top-level domains. */
  readonly tldResolver: Address
  /**
   * An earlier DNSTLDResolver that DNS TLDs named before ENS switched them to `tldResolver`.
   */
  readonly legacyTldResolver?: Address
  /** Resolver mapping DNS names onto ENS names through TXT aliases. */
  readonly aliasResolver: Address
  /** Resolver answering from `ENS1` TXT records. */
  readonly txtResolver: Address
  /** Gateway provider for DNSSEC proofs. */
  readonly gatewayProvider: Address
  /** Registrar that claims DNS names into ENSv2. */
  readonly temporaryRegistrar?: Address
}

/**
 * Hosted contract account (HCA) contracts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2Hca {
  /** Owner signature and session key validator. */
  readonly ownerAndSessionValidator: Address
  /** Set of approved HCA implementation upgrades. */
  readonly upgradeSet: Address
  /** Standalone HCA factory. */
  readonly standaloneFactory: Address
  /** Single-owner standalone HCA implementation. */
  readonly standaloneImplementation: Address
  /** ERC-4337 EntryPoint (v0.7) the HCA accepts UserOperations from. */
  readonly entryPoint: Address
  /** Rhinestone IntentExecutor, the only caller whose session signatures the validator accepts. */
  readonly intentExecutor: Address
  /** Paymaster that reimburses intent execution from the session's refund token. */
  readonly gasRefundPaymaster: Address
}

/**
 * ERC-20 tokens the `.eth` registrar accepts: real stablecoins on mainnet, mocks on testnets.
 * The rent price oracle (`isPaymentToken`) stays the source of truth.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2PaymentTokens {
  readonly dai: Address
  readonly usdc: Address
}

/**
 * A VerifiableFactory and the proxy logic its proxies delegate to. The address of a proxy depends on both, so
 * predicting one needs the factory that deploys it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface VerifiableFactory {
  readonly address: Address
  readonly proxyLogic: Address
}

/**
 * The VerifiableFactory each kind of ENSv2 proxy is deployed through. A factory only verifies its own proxies.
 *
 * **Details**
 *
 * Mainnet has two factories: the ENS app deploys PermissionedResolvers through the one the contracts use, and user
 * registries through the factory ENS deployed on 2026-11-19 (contracts-v2 #508). The contracts read theirs from an
 * immutable `VERIFIABLE_FACTORY()`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2VerifiableFactories {
  /** Factory of the PermissionedResolvers an account deploys. */
  readonly resolvers: VerifiableFactory
  /** Factory of the UserRegistries an account deploys for its subnames. */
  readonly userRegistries: VerifiableFactory
  /** Factory `StandaloneHCAFactory` deploys HCAs through. */
  readonly hcas: VerifiableFactory
  /** Factory `WrapperRegistry` deploys the registries of migrated wrapped names through. */
  readonly wrapperRegistry: Address
  /** Factory `LockedMigrationController` deploys WrapperRegistries through. */
  readonly lockedMigrationController: Address
  /** Factory whose resolver proxies the HCA validator lets a session deploy. */
  readonly hcaOwnerAndSessionValidator: Address
}

/**
 * Behaviour that differs between ENSv2 deployments of the same release. SDK code branches on
 * these flags instead of on the chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Capabilities {
  /**
   * Resolution contracts wrap registry reverts in `ResolutionError(address,bytes)` and reject
   * foreign `OffchainLookup` senders with `InvalidOffchainLookup()`.
   */
  readonly resolutionErrorWrapping: boolean
  /**
   * How WrapperRegistry `initialize` receives its label and roles: passed `explicit`ly
   * (`initialize(bytes32,address,string,uint256)`) or `fuse-derived` from NameWrapper fuses
   * (`initialize(bytes32,address)`).
   */
  readonly wrapperRegistryInitializer: "explicit" | "fuse-derived"
  /**
   * How WrapperRegistry `isEmancipated` is computed: `static` (always `true`) or `role-derived`
   * (from the unemancipated role bitmap).
   */
  readonly wrapperRegistryEmancipation: "static" | "role-derived"
  /** User registries only upgrade to implementations approved by `UPGRADE_SET()`. */
  readonly userRegistryUpgradeGate: boolean
  /**
   * Registries running `implementations.userRegistry` check the `renew` role at their root only
   * (contracts-v2 #505: mainnet since 2026-11-17, Sepolia since 2026-12-07). Every other registry, including those created
   * on an earlier UserRegistry implementation, also accepts it on the name.
   */
  readonly userRegistryRootRenewal: boolean
  /** The HCA validator rejects permits whose source chain is the current chain. */
  readonly hcaSameChainSourceRejected: boolean
  /**
   * EIP-712 domain HCA session approvals are signed under: Rhinestone's `smart-session` domain
   * (contracts-v2 v1.0.1), or the `hca` domain `ENS HCA Authorization` (contracts-v2 #498, v2.0.2).
   */
  readonly hcaSessionDomain: "smart-session" | "hca"
  /** HCA owners can be contracts that sign with ERC-1271 (contracts-v2 #499, not deployed). */
  readonly hcaContractOwners: boolean
  /**
   * Which locked NameWrapper children WrapperRegistry lets migrate: every `emancipated` child (contracts-v2 v2.0.2),
   * or only an emancipated child that still has an ENSv1 registry owner (`emancipated-with-v1-owner`, mainnet's
   * WrapperRegistryImpl built before v2.0.2).
   */
  readonly wrapperRegistryMigratableChild: "emancipated" | "emancipated-with-v1-owner"
}

/**
 * An ENSv2 deployment.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface V2 {
  /** Stable identifier, e.g. `mainnet-v2`. */
  readonly id: string
  readonly chainId: number
  readonly protocol: "v2"
  readonly status: Status
  readonly contracts: V2Contracts
  readonly implementations: V2Implementations
  readonly earlierImplementations?: V2EarlierImplementations
  readonly migration: V2Migration
  readonly infrastructure: V2Infrastructure
  readonly dns?: V2Dns
  readonly hca?: V2Hca
  readonly paymentTokens?: V2PaymentTokens
  readonly verifiableFactories: V2VerifiableFactories
  readonly capabilities: Capabilities
  readonly provenance?: Provenance
}

/**
 * Every ENS deployment on one chain.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Profile {
  /** Network name, e.g. `mainnet`. */
  readonly name: string
  readonly chainId: number
  readonly v1?: V1
  readonly v2?: V2
  /**
   * L2 namespaces whose parent names this deployment resolves: where their names live and the
   * contracts that hold them. ensforge reads names under these parents from their L2.
   */
  readonly namespaces?: Namespaces
}

/**
 * The role an address plays in an ENS deployment, as `Deployments.describe` finds it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface DeployedContract {
  /** The ENS protocol version of the deployment. */
  readonly protocol: "v1" | "v2"
  /** The deployment's ID, e.g. `mainnet-v2`. */
  readonly deployment: string
  /**
   * The group of the deployment that lists the address: `contracts`, `implementations`, `migration`, `dns`, … An
   * address in `legacyPublicResolvers`, `frozenPublicResolvers` or `earlierImplementations` is a superseded build.
   */
  readonly group: string
  /**
   * The contract's key in its group, e.g. `ethRegistry`. A list of builds names its entries for their role
   * (`publicResolver`), and a VerifiableFactory's proxy logic is `<factory>.proxyLogic`.
   */
  readonly contract: string
}
