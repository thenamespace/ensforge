/**
 * Where every ABI in `@ensforge/contracts` comes from. `contracts generate` renders `packages/contracts/src/abis/**`
 * from these pinned sources, and `--check` fails when a committed file no longer matches.
 */

/** The upstream repositories, each pinned to one commit. */
export const repositories = {
  "contracts-v2": {
    repo: "ensdomains/contracts-v2",
    ref: "v2.0.2",
    commit: "567be9ef11cb2820364ef9e07b11487d709e5962"
  },
  "ens-contracts": {
    repo: "ensdomains/ens-contracts",
    ref: "v1.7.0",
    commit: "9b034936a42f462fc04bc0a929a419ede5e18d59"
  },
  // The DNS contracts were redeployed after v1.7.0 (#583, #585) and no release has followed yet.
  "ens-contracts-staging": {
    repo: "ensdomains/ens-contracts",
    ref: "staging",
    commit: "767cd3748e6f3d66a8280e44c1d31782705ceb62"
  }
} as const

/** A pinned repository. */
export type Repository = keyof typeof repositories

/** A deployment record: `<repository>:<path>` of a hardhat-deploy JSON file holding an `abi`. */
export type Record = `${Repository}:${string}`

/** How one ABI is produced. */
export type Source =
  /** The superset of the `abi` of each record; the first record wins when two hold the same signature. */
  | { readonly kind: "records"; readonly records: ReadonlyArray<Record> }
  /** The ABI of a contract verified on Sourcify, for contracts outside ENS's repositories. */
  | { readonly kind: "sourcify"; readonly chainId: number; readonly address: string }
  /**
   * An ABI no record holds (interfaces, abstract contracts, resolver profiles), kept in
   * `scripts/contracts/carried/<key>.json`; `origin` says where it was taken from.
   */
  | { readonly kind: "carried"; readonly origin: string }
  /** The items named in `names`, taken from the ABI generated for `from`. */
  | { readonly kind: "pick"; readonly from: string; readonly names: ReadonlyArray<string> }
  /** Every item of one `type` in the `v1` and `v2` ABIs, plus the carried items of `extra`. */
  | { readonly kind: "union"; readonly type: "error" | "event"; readonly extra: string }

/** One generated ABI: its documentation and source. */
export interface Entry {
  readonly summary: string
  readonly see?: string
  readonly source: Source
}

/** The ABI groups, in the order `Abis` lists them, with the summary of their module. */
export const groups = {
  v1: "ENSv1 contract ABIs from ens-contracts, keyed by contract.",
  "v1/interfaces": "Trimmed ENSv1 ABIs: the interfaces of ens-contracts, keyed by contract.",
  v2: "ENSv2 contract ABIs from contracts-v2, keyed by contract.",
  "v2/interfaces": "ENSv2 interface ABIs from contracts-v2, keyed by interface.",
  shared: "ABIs shared by ENSv1 and ENSv2: token standards, ERC-165, resolver profiles, errors and events.",
  basenames: "Basenames contract ABIs: `base.eth` names on Base.",
  "basenames/interfaces": "The parts of the Basenames ABIs that ensforge reads.",
  celonames: "Celonames contract ABIs: `celo.eth` names on Celo.",
  "celonames/interfaces": "The parts of the Celonames ABIs that ensforge reads.",
  durin: "Durin contract ABIs: L2 subname registries behind an L1 resolver.",
  "durin/interfaces": "The parts of the Durin ABIs that ensforge reads.",
  namespace: "Namespace contract ABIs: L2 subnames of Namespace parent names.",
  "namespace/interfaces": "The parts of the Namespace ABIs that ensforge reads.",
  safe: "Safe smart account ABIs: the Safe singleton, its proxy factory and `MultiSendCallOnly`, v1.4.1.",
  "safe/interfaces": "The parts of the Safe ABIs that ensforge reads: what tells a Safe apart, and its executions."
} as const

/** An ABI group. */
export type Group = keyof typeof groups

const v1 = (...files: ReadonlyArray<string>): Source => ({
  kind: "records",
  records: [
    ...files.map((file) => `ens-contracts:deployments/mainnet/${file}.json` as const),
    ...files.map((file) => `ens-contracts:deployments/sepolia/${file}.json` as const)
  ]
})

// The DNS contracts redeployed after v1.7.0, then the v1.7.0 Sepolia build: Sepolia's Root still has the old
// registrar as its controller, so the old registrar, oracle and resolver are the live ones there.
const dns = (file: string): Source => ({
  kind: "records",
  records: [
    `ens-contracts-staging:deployments/mainnet/${file}.json`,
    `ens-contracts-staging:deployments/sepolia/${file}.json`,
    `ens-contracts:deployments/sepolia/${file}.json`
  ]
})

// Mainnet first: its records are the code most names run.
const v2 = (...files: ReadonlyArray<string>): Source => ({
  kind: "records",
  records: [
    ...files.map((file) => `contracts-v2:contracts/deployments/mainnet/${file}.json` as const),
    ...files.map((file) => `contracts-v2:contracts/deployments/sepolia/${file}.json` as const)
  ]
})

const records = (...list: ReadonlyArray<Record>): Source => ({ kind: "records", records: list })

const sourcify = (chainId: number, address: string): Source => ({ kind: "sourcify", chainId, address })

const carried = (origin: string): Source => ({ kind: "carried", origin })

const sourcifyUrl = (chainId: number, address: string) => `https://repo.sourcify.dev/${chainId}/${address}`

const ensContractsSource = (path: string) => `https://github.com/ensdomains/ens-contracts/blob/v1.7.0/contracts/${path}`

const contractsV2Source = (path: string) =>
  `https://github.com/ensdomains/contracts-v2/blob/v2.0.2/contracts/src/${path}`

/** Every ABI, keyed `<group>/<name>`; `name` is its export name. */
export const entries: { readonly [key: string]: Entry } = {
  // ENSv1, ens-contracts v1.7.0.
  "v1/baseRegistrar": {
    summary: "The `.eth` ERC-721 registrar (`BaseRegistrarImplementation`).",
    source: v1("BaseRegistrarImplementation")
  },
  "v1/bulkRenewal": {
    summary: "The original bulk renewal helper (`BulkRenewal`), which renews through the registrar controller.",
    see: ensContractsSource("ethregistrar/BulkRenewal.sol"),
    source: carried("ens-contracts v1.7.0 `BulkRenewal`")
  },
  "v1/defaultReverseRegistrar": {
    summary: "The registrar of `default.reverse`: the chain-independent primary name of an address.",
    source: v1("DefaultReverseRegistrar")
  },
  "v1/defaultReverseResolver": {
    summary: "The resolver of `reverse`, which answers `default.reverse` names, many at once with `resolveNames`.",
    source: v1("DefaultReverseResolver")
  },
  "v1/dnsRegistrar": {
    summary:
      "The DNSSEC registrar that claims DNS names into ENSv1: the build redeployed after ens-contracts #583 and #585, and the v1.7.0 build Sepolia still runs.",
    source: dns("DNSRegistrar")
  },
  "v1/dnssecOracle": {
    summary: "The DNSSEC oracle (`DNSSECImpl`) that verifies signed DNS record sets.",
    source: dns("DNSSECImpl")
  },
  "v1/publicSuffixList": {
    summary: "The public suffix list (`SimplePublicSuffixList`) the DNS registrar imports names under.",
    source: records("ens-contracts:deployments/mainnet/SimplePublicSuffixList.json")
  },
  "v1/ensRegistry": {
    summary: "The ENS registry: owner, resolver and TTL of every ENSv1 name.",
    source: v1("ENSRegistry")
  },
  "v1/ethRegistrarController": {
    summary: "The `.eth` registrar controller that registers unwrapped names (`ETHRegistrarController`).",
    source: v1("ETHRegistrarController")
  },
  "v1/exponentialPremiumPriceOracle": {
    summary: "The `.eth` price oracle with an exponentially decaying premium for recently expired names.",
    source: v1("ExponentialPremiumPriceOracle")
  },
  "v1/extendedDnsResolver": {
    summary: "The resolver that answers ENS records from the `ENS1` TXT records of a gasless DNS name.",
    source: records(
      "ens-contracts-staging:deployments/mainnet/ExtendedDNSResolver.json",
      "ens-contracts-staging:deployments/sepolia/ExtendedDNSResolver.json"
    )
  },
  "v1/l2ReverseRegistrar": {
    summary: "The L2 reverse registrar: where an address sets its primary name for one L2 (`<coinType>.reverse`).",
    source: records("ens-contracts:deployments/optimism/L2ReverseRegistrar.json")
  },
  "v1/l2ReverseRegistrarWithMigration": {
    summary: "The L2 reverse registrar with the migration entry points used to copy names from the previous registrar.",
    see: ensContractsSource("reverseRegistrar/L2ReverseRegistrarWithMigration.sol"),
    source: carried("ens-contracts v1.7.0 `L2ReverseRegistrarWithMigration`")
  },
  "v1/linearPremiumPriceOracle": {
    summary: "The `.eth` price oracle with a linearly decaying premium, which the exponential oracle replaced.",
    see: ensContractsSource("ethregistrar/LinearPremiumPriceOracle.sol"),
    source: carried("ens-contracts v1.7.0 `LinearPremiumPriceOracle`")
  },
  "v1/migrationHelper": {
    summary: "The ENSv1 helper that moves unwrapped and wrapped names into ENSv2 in one call.",
    source: v1("MigrationHelper")
  },
  "v1/nameWrapper": {
    summary: "The NameWrapper: wrapped names as ERC-1155 tokens with fuses.",
    source: v1("NameWrapper")
  },
  "v1/nameWrapperUpgrade": {
    summary: "The receiver a wrapped name moves to when the NameWrapper upgrades it (`INameWrapperUpgrade`).",
    see: ensContractsSource("wrapper/INameWrapperUpgrade.sol"),
    source: carried("ens-contracts v1.7.0 `INameWrapperUpgrade`")
  },
  "v1/offchainDnsResolver": {
    summary: "The resolver of gasless DNS names, which proves `ENS1` TXT records with DNSSEC through CCIP-Read.",
    source: dns("OffchainDNSResolver")
  },
  "v1/priceOracle": {
    summary: "The `.eth` price oracle interface (`IPriceOracle`).",
    see: ensContractsSource("ethregistrar/IPriceOracle.sol"),
    source: carried("ens-contracts v1.7.0 `IPriceOracle`")
  },
  "v1/publicResolver": {
    summary: "The ENS public resolver.",
    source: v1("PublicResolver")
  },
  "v1/reverseRegistrar": {
    summary: "The registrar of `addr.reverse`: the Ethereum primary name of an address.",
    source: v1("ReverseRegistrar")
  },
  "v1/root": {
    summary: "The owner of the ENS root, which lets its controllers (such as the DNS registrar) take top-level names.",
    source: v1("Root")
  },
  "v1/stablePriceOracle": {
    summary: "The `.eth` price oracle without a premium (`StablePriceOracle`).",
    see: ensContractsSource("ethregistrar/StablePriceOracle.sol"),
    source: carried("ens-contracts v1.7.0 `StablePriceOracle`")
  },
  "v1/standaloneReverseRegistrar": {
    summary: "The base of the reverse registrars that store names themselves (`StandaloneReverseRegistrar`).",
    see: ensContractsSource("reverseRegistrar/StandaloneReverseRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `StandaloneReverseRegistrar`")
  },
  "v1/staticBulkRenewal": {
    summary: "The bulk renewal helper for `.eth` names (`StaticBulkRenewal`).",
    source: v1("StaticBulkRenewal")
  },
  "v1/universalResolver": {
    summary: "The ENSv1 Universal Resolver.",
    source: v1("UniversalResolver")
  },
  "v1/wrappedEthRegistrarController": {
    summary: "The `.eth` registrar controller that registers names directly into the NameWrapper.",
    source: records("ens-contracts:deployments/mainnet/WrappedETHRegistrarController.json")
  },

  "v1/interfaces/bulkRenewal": {
    summary: "The bulk renewal interface (`IBulkRenewal`).",
    see: ensContractsSource("ethregistrar/IBulkRenewal.sol"),
    source: carried("ens-contracts v1.7.0 `IBulkRenewal`")
  },
  "v1/interfaces/defaultReverseRegistrar": {
    summary: "The default reverse registrar interface (`IDefaultReverseRegistrar`).",
    see: ensContractsSource("reverseRegistrar/IDefaultReverseRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `IDefaultReverseRegistrar`")
  },
  "v1/interfaces/dnsRegistrar": {
    summary: "The DNS registrar interface (`IDNSRegistrar`).",
    see: ensContractsSource("dnsregistrar/IDNSRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `IDNSRegistrar`")
  },
  "v1/interfaces/dnssecOracle": {
    summary: "The DNSSEC oracle interface (`DNSSEC`).",
    see: ensContractsSource("dnssec-oracle/DNSSEC.sol"),
    source: carried("ens-contracts v1.7.0 `DNSSEC`")
  },
  "v1/interfaces/ethRegistrarController": {
    summary: "The `.eth` registrar controller interface (`IETHRegistrarController`).",
    see: ensContractsSource("ethregistrar/IETHRegistrarController.sol"),
    source: carried("ens-contracts v1.7.0 `IETHRegistrarController`")
  },
  "v1/interfaces/l2ReverseRegistrar": {
    summary: "The L2 reverse registrar interface (`IL2ReverseRegistrar`).",
    see: ensContractsSource("reverseRegistrar/IL2ReverseRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `IL2ReverseRegistrar`")
  },
  "v1/interfaces/linearPremiumPriceOracle": {
    summary: "The linear premium price oracle interface (`ILinearPremiumPriceOracle`).",
    see: ensContractsSource("ethregistrar/ILinearPremiumPriceOracle.sol"),
    source: carried("ens-contracts v1.7.0 `ILinearPremiumPriceOracle`")
  },
  "v1/interfaces/reverseRegistrar": {
    summary: "The reverse registrar interface (`IReverseRegistrar`).",
    see: ensContractsSource("reverseRegistrar/IReverseRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `IReverseRegistrar`")
  },
  "v1/interfaces/standaloneReverseRegistrar": {
    summary: "The standalone reverse registrar interface (`IStandaloneReverseRegistrar`).",
    see: ensContractsSource("reverseRegistrar/IStandaloneReverseRegistrar.sol"),
    source: carried("ens-contracts v1.7.0 `IStandaloneReverseRegistrar`")
  },

  // ENSv2, contracts-v2 v2.0.2.
  "v2/batchRegistrar": {
    summary: "The batch registration helper, deployed as `BatchRegistrar` (`.eth`) and `RootBatchRegistrar` (root).",
    source: v2("BatchRegistrar", "RootBatchRegistrar")
  },
  "v2/boxedEnsUriRenderer": {
    summary: "The token URI renderer for names held in boxed (wrapped) registries.",
    source: v2("BoxedENSURIRenderer")
  },
  "v2/contractNamer": {
    summary: "The upgradeable contract that sets reverse names for ENSv2 contracts (proxy and implementation).",
    source: v2("ContractNamer")
  },
  "v2/defaultReverseRegistrarAdapter": {
    summary: "The adapter that sets the default (chain-independent) primary name of an account or its HCA.",
    source: v2("DefaultReverseRegistrarAdapter")
  },
  "v2/dnsAliasResolver": {
    summary: "The resolver that maps a DNS name onto an ENS name through a TXT alias record.",
    source: v2("DNSAliasResolver")
  },
  "v2/dnsTldResolver": {
    summary: "The resolver of DNS top-level domains, for names imported with DNSSEC or TXT records.",
    source: records(
      "contracts-v2:contracts/deployments/mainnet-adhoc/DNSTLDResolver.json",
      "contracts-v2:contracts/deployments/mainnet/DNSTLDResolver.json",
      "contracts-v2:contracts/deployments/sepolia/DNSTLDResolver.json"
    )
  },
  "v2/dnsTxtResolver": {
    summary: "The resolver that answers ENS records from `ENS1` DNS TXT records.",
    source: v2("DNSTXTResolver")
  },
  "v2/dnssecGatewayProvider": {
    summary: "The gateway provider that lists the CCIP-Read gateways serving DNSSEC proofs.",
    source: v2("DNSSECGatewayProvider")
  },
  "v2/ensUriRenderer": {
    summary: "The static token URI renderer for registry tokens.",
    source: v2("ENSURIRenderer")
  },
  "v2/ensV1Resolver": {
    summary: "The resolver that forwards resolution of unmigrated names to the ENSv1 registry.",
    source: v2("ENSV1Resolver")
  },
  "v2/ensV2Resolver": {
    summary: "The resolver that resolves names through the ENSv2 registry tree.",
    source: v2("ENSV2Resolver")
  },
  "v2/ethRegistrar": {
    summary: "The commit-reveal registrar of second-level `.eth` names.",
    source: v2("ETHRegistrar")
  },
  "v2/ethRenewerV1": {
    summary: "The renewal controller of unmigrated ENSv1 `.eth` names.",
    source: v2("ETHRenewerV1")
  },
  "v2/graveyard": {
    summary: "The holder of ENSv1 tokens retired by migration.",
    source: v2("Graveyard")
  },
  "v2/hcaAuthorizer": {
    summary: "The HCA authorizer, which resolves a Hosted Contract Account to the owner it acts for.",
    see: contractsV2Source("hca/HCAAuthorizer.sol"),
    source: carried("contracts-v2 v1.0.1 `HCAAuthorizer`, unchanged in v2.0.2")
  },
  "v2/hcaFundingSessionValidator": {
    summary: "The validator of HCA sessions that fund an account, deployed on Base Sepolia.",
    see: contractsV2Source("hca/HCAFundingSessionValidator.sol"),
    // Its Base Sepolia record (contracts-v2 v2.0.2) carries no ABI.
    source: carried("contracts-v2 v1.0.1 `HCAFundingSessionValidator`, unchanged in v2.0.2")
  },
  "v2/hcaOwnerAndSessionValidator": {
    summary: "The validator of HCA owner signatures and session keys.",
    source: v2("HCAOwnerAndSessionValidator")
  },
  "v2/labelStore": {
    summary: "The store that maps label hashes to their plaintext labels.",
    source: v2("LabelStore")
  },
  "v2/lockedMigrationController": {
    summary: "The migration controller of locked (fuse-burned) NameWrapper names, behind a proxy.",
    source: v2("LockedMigrationController")
  },
  "v2/migrationHelper": {
    summary: "The helper that batches ENSv1 to ENSv2 migrations.",
    source: v2("MigrationHelper")
  },
  "v2/permissionedAddressSet": {
    summary: "The role-managed address set, deployed as `PublicResolverSet`, `RegistryUpgradeSet` and `HCAUpgradeSet`.",
    source: v2("PublicResolverSet", "RegistryUpgradeSet", "HCAUpgradeSet")
  },
  "v2/permissionedRegistry": {
    summary: "The role-based registry, deployed as `RootRegistry` (top-level names) and `ETHRegistry` (`.eth` names).",
    source: v2("ETHRegistry", "RootRegistry")
  },
  "v2/permissionedResolver": {
    summary: "The role-based ENSv2 resolver, deployed per account through the VerifiableFactory.",
    source: v2("PermissionedResolverImpl")
  },
  "v2/publicResolver": {
    summary: "The shared public resolver of ENSv2 names.",
    source: v2("PublicResolverV2")
  },
  "v2/reverseRegistrarAdapter": {
    summary: "The adapter that sets the Ethereum primary name of an account or its HCA.",
    source: v2("ReverseRegistrarAdapter")
  },
  "v2/standaloneHcaFactory": {
    summary: "The factory that deploys standalone Hosted Contract Accounts (HCAs).",
    source: v2("StandaloneHCAFactory")
  },
  "v2/standaloneSingleOwnerHca": {
    summary: "The single-owner standalone HCA implementation.",
    source: v2("StandaloneHCAImplementation")
  },
  "v2/standardRentPriceOracle": {
    summary: "The rent price oracle of `.eth` registrations and renewals.",
    source: v2("StandardRentPriceOracle")
  },
  "v2/temporaryDnsRegistrar": {
    summary: "The temporary registrar that claims DNS names into ENSv2.",
    source: records(
      "contracts-v2:contracts/deployments/mainnet-adhoc/TemporaryDNSRegistrar.json",
      "contracts-v2:contracts/deployments/sepolia/TemporaryDNSRegistrar.json"
    )
  },
  "v2/universalHelper": {
    summary: "The read helper for registry-walking lookups (`findExactOwner`, `findRegistries`, `findParentRegistry`).",
    source: v2("UniversalHelper")
  },
  "v2/universalResolver": {
    summary: "The Universal Resolver implementation that resolves through ENSv2, with ENSv1 fallback.",
    source: v2("UniversalResolverV2")
  },
  "v2/universalResolverProxy": {
    summary:
      "The upgradeable Universal Resolver proxy: the public `0xeeee…eeee` proxy and the ENS-managed one behind it.",
    source: v2("UpgradableUniversalResolverProxy", "ManagedUniversalResolverProxy")
  },
  "v2/universalResolverV1": {
    summary: "The Universal Resolver implementation that resolves through the ENSv1 registry only.",
    source: v2("UniversalResolverV1")
  },
  "v2/unlockedMigrationController": {
    summary: "The migration controller of unlocked ENSv1 names.",
    source: v2("UnlockedMigrationController")
  },
  // Registries keep the implementation they were created with: the older ones are still live on mainnet.
  "v2/userRegistry": {
    summary: "The implementation of user-owned subname registries, deployed per name through the VerifiableFactory.",
    source: records(
      "contracts-v2:contracts/deployments/mainnet-adhoc/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/sepolia/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-adhoc-redeploy-20261117/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-adhoc-redeploy-20261111-r2/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-adhoc-redeploy-20261111/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-adhoc-redeploy-20261109/UserRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-redeploy-20261026/UserRegistryImpl.json"
    )
  },
  "v2/verifiableFactory": {
    summary: "The factory that deploys verifiable proxies: resolvers, user registries, wrapper registries and HCAs.",
    source: records(
      "contracts-v2:contracts/deployments/mainnet-adhoc/VerifiableFactory.json",
      "contracts-v2:contracts/deployments/mainnet/VerifiableFactory.json",
      "contracts-v2:contracts/deployments/sepolia/VerifiableFactory.json"
    )
  },
  // Wrapper registries keep the implementation they were migrated with: the older ones are still live on mainnet.
  "v2/wrapperRegistry": {
    summary: "The implementation of the registries of migrated NameWrapper names.",
    source: records(
      "contracts-v2:contracts/deployments/sepolia/WrapperRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet/WrapperRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-redeploy-20261026/WrapperRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-redeploy-20261023/WrapperRegistryImpl.json",
      "contracts-v2:contracts/deployments/mainnet-redeploy-20261018/WrapperRegistryImpl.json"
    )
  },

  ...interfaces("v2/interfaces", contractsV2Source, {
    addressSet: ["IAddressSet", "utils/interfaces/IAddressSet.sol"],
    contractName: ["IContractName", "reverse-registrar/interfaces/IContractName.sol"],
    contractNamer: ["IContractNamer", "reverse-registrar/interfaces/IContractNamer.sol"],
    enhancedAccessControl: ["IEnhancedAccessControl", "access-control/interfaces/IEnhancedAccessControl.sol"],
    erc1155Singleton: ["IERC1155Singleton", "erc1155/interfaces/IERC1155Singleton.sol"],
    ethRegistrar: ["IETHRegistrar", "registrar/interfaces/IETHRegistrar.sol"],
    ethRenewer: ["IETHRenewer", "registrar/interfaces/IETHRenewer.sol"],
    l2ReverseRegistrar: ["IL2ReverseRegistrar", "reverse-registrar/interfaces/IL2ReverseRegistrar.sol"],
    labelStore: ["ILabelStore", "utils/interfaces/ILabelStore.sol"],
    ownedRegistry: ["IOwnedRegistry", "registry/interfaces/IOwnedRegistry.sol"],
    permissionedRegistry: ["IPermissionedRegistry", "registry/interfaces/IPermissionedRegistry.sol"],
    permissionedResolver: ["IPermissionedResolver", "resolver/interfaces/IPermissionedResolver.sol"],
    registry: ["IRegistry", "registry/interfaces/IRegistry.sol"],
    registryEvents: ["IRegistryEvents", "registry/interfaces/IRegistryEvents.sol"],
    registryUriRenderer: ["IRegistryURIRenderer", "registry/interfaces/IRegistryURIRenderer.sol"],
    rentPriceOracle: ["IRentPriceOracle", "registrar/interfaces/IRentPriceOracle.sol"],
    standaloneHcaFactory: ["IStandaloneHCAFactory", "hca/interfaces/IStandaloneHCAFactory.sol"],
    standaloneHcaOwner: ["IStandaloneHCAOwner", "hca/interfaces/IStandaloneHCAOwner.sol"],
    standardRegistry: ["IStandardRegistry", "registry/interfaces/IStandardRegistry.sol"],
    temporalRegistry: ["ITemporalRegistry", "registry/interfaces/ITemporalRegistry.sol"],
    tokenizedRegistry: ["ITokenizedRegistry", "registry/interfaces/ITokenizedRegistry.sol"],
    universalResolver: ["IUniversalResolverExtended", "universalResolver/interfaces/IUniversalResolverExtended.sol"],
    universalSignatureValidator: [
      "IUniversalSignatureValidator",
      "utils/interfaces/IUniversalSignatureValidator.sol"
    ],
    wrapperRegistry: ["IWrapperRegistry", "registry/interfaces/IWrapperRegistry.sol"]
  }),

  // Shared, hand-curated: the standards and resolver profiles every resolver implements in part.
  "shared/abiResolver": { summary: "The ENSIP-4 contract ABI resolver profile.", source: carried("ENSIP-4") },
  "shared/addrResolver": { summary: "The legacy ETH-only address resolver profile.", source: carried("ENSIP-1") },
  "shared/addressResolver": {
    summary: "The ENSIP-9 multicoin address resolver profile.",
    source: carried("ENSIP-9")
  },
  "shared/contenthashResolver": {
    summary: "The ENSIP-7 content hash resolver profile.",
    source: carried("ENSIP-7")
  },
  "shared/contentResolver": {
    summary: "The legacy content hash profile of the first ENS resolvers (`content`, a Swarm hash), before ENSIP-7.",
    source: carried("EIP-137 `content`")
  },
  "shared/dataResolver": { summary: "The ENSIP-24 arbitrary data resolver profile.", source: carried("ENSIP-24") },
  "shared/dnsRecordResolver": {
    summary: "The DNS record resolver profile, for wire-format DNS records.",
    source: carried("ens-contracts v1.7.0 `IDNSRecordResolver`")
  },
  "shared/dnsZoneResolver": {
    summary: "The DNS zone hash resolver profile.",
    source: carried("ens-contracts v1.7.0 `IDNSZoneResolver`")
  },
  "shared/dnssecGateway": {
    summary: "The off-chain DNSSEC gateway interface (`IDNSGateway`, ENSIP-17), which returns signed record sets.",
    source: carried("ens-contracts v1.7.0 `IDNSGateway`")
  },
  "shared/entryPoint": {
    summary: "The deposits of the ERC-4337 EntryPoint 0.7: what an account holds there to pay for its UserOperations.",
    source: carried("eth-infinitism account-abstraction v0.7.0 `IStakeManager`")
  },
  "shared/erc1155": { summary: "The ERC-1155 multi-token standard.", source: carried("viem `erc1155Abi`") },
  "shared/erc1155Receiver": {
    summary: "The ERC-1155 receiver hooks a contract implements to accept ERC-1155 tokens.",
    source: carried("EIP-1155 `ERC1155TokenReceiver`")
  },
  "shared/erc165": { summary: "ERC-165 interface detection.", source: carried("EIP-165") },
  "shared/erc20": { summary: "The ERC-20 token standard.", source: carried("viem `erc20Abi`") },
  "shared/erc2612": {
    summary: "ERC-20 permits (EIP-2612) and the token's EIP-712 domain (ERC-5267 `eip712Domain`, or `version()`).",
    source: carried("EIP-2612 and ERC-5267")
  },
  "shared/erc721": { summary: "The ERC-721 non-fungible token standard.", source: carried("viem `erc721Abi`") },
  "shared/errors": {
    summary: "Every custom error of the ENS contracts in this package, plus the errors ENS calls raise from outside "
      + "them: OpenZeppelin `IERC20Errors`, the HCA's `NoNFTAllowed`, ERC-5559 `StorageHandledBy…`, ERC-7884 "
      + "`OperationHandled…` and the unruggable gateway verifier errors. Use it to decode a revert from any ENS call.",
    source: { kind: "union", type: "error", extra: "shared/extraErrors" }
  },
  "shared/events": {
    summary: "Every event of the ENS contracts in this package, for indexers and receipt decoding.",
    source: { kind: "union", type: "event", extra: "shared/extraEvents" }
  },
  "shared/extendedDnsResolver": {
    summary: "The extended DNS resolution profile, with caller-provided context (`IExtendedDNSResolver`).",
    source: carried("ens-contracts v1.7.0 `IExtendedDNSResolver`")
  },
  "shared/extendedResolver": {
    summary: "The ENSIP-10 wildcard resolution profile (`IExtendedResolver`).",
    source: carried("ENSIP-10")
  },
  "shared/hasAddressResolver": {
    summary: "The optional address-presence profile of current ENS resolvers (`IHasAddressResolver`).",
    source: carried("ens-contracts v1.7.0 `IHasAddressResolver`")
  },
  "shared/interfaceResolver": {
    summary: "The ERC-165 interface implementer resolver profile.",
    source: carried("ENSIP-8")
  },
  "shared/multicallResolver": {
    summary: "Resolver-native batching, for reading several records of one name in one call.",
    source: carried("ens-contracts v1.7.0 `IMulticallable`")
  },
  "shared/nameResolver": { summary: "The ENSIP-3 reverse name resolver profile.", source: carried("ENSIP-3") },
  "shared/ownable": {
    summary:
      "`Ownable.owner()`: the account that controls a contract, which reverse registrars check before naming it.",
    source: carried("OpenZeppelin `Ownable`")
  },
  "shared/operationRouter": {
    summary: "The ERC-7884 operation router: where a resolver takes a write, on another chain or through a gateway.",
    source: carried("ERC-7884 `OperationRouter`")
  },
  "shared/pubkeyResolver": { summary: "The SECP256k1 public key resolver profile.", source: carried("ENSIP-1") },
  "shared/textResolver": { summary: "The ENSIP-5 text record resolver profile.", source: carried("ENSIP-5") },
  "shared/universalResolverFindResolver": {
    summary: "Resolver discovery (`findResolver`), shared by the ENSv1 and ENSv2 Universal Resolvers.",
    source: carried("ens-contracts v1.7.0 `IUniversalResolver`")
  },
  "shared/versionableResolver": {
    summary: "The resolver profile that clears every record of a name by bumping its version.",
    source: carried("ens-contracts v1.7.0 `IVersionableResolver`")
  },

  // L2 families: contracts verified on Sourcify, at the addresses they run at.
  "basenames/baseRegistrar": {
    summary: "The ERC-721 registrar of `base.eth` and `basetest.eth` names (token ID: the labelhash).",
    see: sourcifyUrl(8453, "0x03c4738Ee98aE44591e1A4A4F3CaB6641d95DD9a"),
    source: sourcify(8453, "0x03c4738Ee98aE44591e1A4A4F3CaB6641d95DD9a")
  },
  "basenames/l2Resolver": {
    summary:
      "The resolver of Basenames on Base (`UpgradeableL2Resolver`); the older `L2Resolver` has the same profiles.",
    see: sourcifyUrl(8453, "0xf74b949f2105178eEEd4Ef35a131715E967337ab"),
    source: sourcify(8453, "0xf74b949f2105178eEEd4Ef35a131715E967337ab")
  },
  "basenames/interfaces/baseRegistrar": {
    summary: "The functions ensforge reads from the Basenames registrar: who holds a name and until when.",
    source: { kind: "pick", from: "basenames/baseRegistrar", names: ["nameExpires", "ownerOf"] }
  },
  "celonames/registry": {
    summary: "The registry of `celo.eth` names on Celo: an ERC-721 with `expiries` that is also their resolver.",
    see: sourcifyUrl(42220, "0x4d7912779679AFdC592CBd4674b32Fcb189395F7"),
    source: sourcify(42220, "0x4d7912779679AFdC592CBd4674b32Fcb189395F7")
  },
  "celonames/interfaces/registry": {
    summary: "The functions ensforge reads from the Celonames registry: who holds a name, until when, and who may "
      + "write its records.",
    source: {
      kind: "pick",
      from: "celonames/registry",
      names: ["expiries", "isApprovedForAll", "isRegistrar", "ownerOf"]
    }
  },
  "durin/l1Resolver": {
    summary: "The Ethereum resolver that maps a parent name to its L2 chain and registry (`l2Registry`).",
    see: sourcifyUrl(11155111, "0x8A968aB9eb8C084FBC44c531058Fc9ef945c3D61"),
    source: sourcify(11155111, "0x8A968aB9eb8C084FBC44c531058Fc9ef945c3D61")
  },
  "durin/l2Registry": {
    summary: "The L2 registry of a Durin name: an ERC-721 (token ID: the namehash) that is also its resolver.",
    see: sourcifyUrl(8453, "0xdeB09eB3111cB75d538216e8B8fC30047d75fb34"),
    source: sourcify(8453, "0xdeB09eB3111cB75d538216e8B8fC30047d75fb34")
  },
  "durin/interfaces/l1Resolver": {
    summary: "The functions ensforge reads from Durin's L1Resolver: where a parent name's registry lives.",
    source: { kind: "pick", from: "durin/l1Resolver", names: ["l2Registry"] }
  },
  "durin/interfaces/l2Registry": {
    summary: "The functions ensforge reads from a Durin L2Registry: the name it serves, owners and record writers.",
    source: { kind: "pick", from: "durin/l2Registry", names: ["baseNode", "getApproved", "owner", "registrars"] }
  },
  "namespace/ensNameRegistry": {
    summary: "The L2 registry of one Namespace parent name: an ERC-721 (token ID: the namehash) with `expiries`.",
    see: sourcifyUrl(8453, "0x46952fF2321498cB56447c76740966621b709706"),
    source: sourcify(8453, "0x46952fF2321498cB56447c76740966621b709706")
  },
  "namespace/hybridResolver": {
    summary: "The Ethereum resolver of Namespace parent names; `configs(node)` names the chain of their subnames.",
    see: sourcifyUrl(1, "0xe5A0277018879679d18cCDb66B52BD06f7fE95FD"),
    source: sourcify(1, "0xe5A0277018879679d18cCDb66B52BD06f7fE95FD")
  },
  "namespace/hybridResolverV2": {
    summary: "The ENSv2-aware Ethereum resolver of Namespace parent names, with a route table (`findRoute`).",
    see: sourcifyUrl(1, "0x0A67542cbD8d71CB760d1EeB5a4b4a77ea35Ff9b"),
    source: sourcify(1, "0x0A67542cbD8d71CB760d1EeB5a4b4a77ea35Ff9b")
  },
  "namespace/namePublicResolver": {
    summary: "The shared resolver of Namespace L2 names, which stores their records.",
    see: sourcifyUrl(8453, "0x32d63B83BBA5a25f1f8aE308d7fd1F3c0b1abfA6"),
    source: sourcify(8453, "0x32d63B83BBA5a25f1f8aE308d7fd1F3c0b1abfA6")
  },
  "namespace/nodeRegistryResolver": {
    summary: "The contract that maps a Namespace parent name to its L2 registry (`nodeRegistries`).",
    see: sourcifyUrl(8453, "0x0D8e2772B4D8d58C8a66EEc5bf77c07934b84942"),
    source: sourcify(8453, "0x0D8e2772B4D8d58C8a66EEc5bf77c07934b84942")
  },
  "namespace/interfaces/ensNameRegistry": {
    summary: "The functions ensforge reads from a Namespace registry: who holds a name and until when.",
    source: { kind: "pick", from: "namespace/ensNameRegistry", names: ["expiries", "ownerOf"] }
  },
  "namespace/interfaces/hybridResolver": {
    summary: "The functions ensforge reads from Namespace's hybrid resolver: where a parent's names resolve.",
    source: { kind: "pick", from: "namespace/hybridResolver", names: ["configs"] }
  },
  "namespace/interfaces/hybridResolverV2": {
    summary: "The functions ensforge reads from Namespace's HybridResolverV2: the route a name resolves through.",
    source: { kind: "pick", from: "namespace/hybridResolverV2", names: ["findRoute"] }
  },
  "namespace/interfaces/nodeRegistryResolver": {
    summary: "The functions ensforge reads from Namespace's NodeRegistryResolver: a parent's registry.",
    source: { kind: "pick", from: "namespace/nodeRegistryResolver", names: ["nodeRegistries"] }
  },

  // Safe accounts: a write from a Safe lands only once its owners sign, as the Safe's execution of a `safeTxHash`.
  "safe/safe": {
    summary: "The Safe v1.4.1 singleton every Safe proxy delegates to: owners, threshold and `execTransaction`.",
    see: sourcifyUrl(1, "0x41675C099F32341bf84BFc5382aF534df5C7461a"),
    source: sourcify(1, "0x41675C099F32341bf84BFc5382aF534df5C7461a")
  },
  "safe/safeProxyFactory": {
    summary: "The Safe v1.4.1 proxy factory, which deploys a Safe proxy and sets it up in one call.",
    see: sourcifyUrl(1, "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67"),
    source: sourcify(1, "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67")
  },
  "safe/multiSendCallOnly": {
    summary:
      "The Safe v1.4.1 `MultiSendCallOnly` library a Safe delegates to, to run several calls as one transaction.",
    see: sourcifyUrl(1, "0x9641d764fc13c8B624c04430C7356C1C7C8102e2"),
    source: sourcify(1, "0x9641d764fc13c8B624c04430C7356C1C7C8102e2")
  },
  "safe/interfaces/safe": {
    summary: "The members ensforge reads from a Safe: its version and threshold, and the events of its executions. "
      + "Safe v1.3 logs the same events without indexing `txHash`.",
    source: {
      kind: "pick",
      from: "safe/safe",
      names: ["ExecutionFailure", "ExecutionSuccess", "VERSION", "getThreshold"]
    }
  }
}

function interfaces(
  group: string,
  sourceUrl: (path: string) => string,
  list: { readonly [name: string]: readonly [contract: string, path: string] }
): { readonly [key: string]: Entry } {
  return Object.fromEntries(
    Object.entries(list).map(([name, [contract, path]]) => [
      `${group}/${name}`,
      {
        summary: `The \`${contract}\` interface.`,
        see: sourceUrl(path),
        source: carried(`contracts-v2 v1.0.1 \`${contract}\`, unchanged in v2.0.2`)
      }
    ])
  )
}
