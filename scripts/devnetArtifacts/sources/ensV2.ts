import { type Source, v2Build, v2Deployment } from "../Source.ts"

/** ENSv2 and the HCA stack at contracts-v2 v2.0.2: the mainnet build of each contract, and Sepolia's where it differs. */
export const ensV2: { readonly [name: string]: Source } = {
  // The live mainnet build of each contract: the record whose address `@ensforge/contracts` lists.
  "v2/ContractNamerImplementation": v2Deployment("mainnet/ContractNamer_Implementation.json"),
  "v2/ContractNamerProxy": v2Deployment("mainnet/ContractNamer_Proxy.json"),
  "v2/LabelStore": v2Deployment("mainnet/LabelStore.json"),
  "v2/ENSURIRenderer": v2Deployment("mainnet/ENSURIRenderer.json"),
  "v2/BoxedENSURIRenderer": v2Deployment("mainnet/BoxedENSURIRenderer.json"),
  // Resolvers, HCAs and wrapper registries are proxies of the first factory; user registries of the second, whose
  // proxy logic differs.
  "v2/VerifiableFactory": v2Deployment("mainnet/VerifiableFactory.json"),
  "v2/UserRegistryVerifiableFactory": v2Deployment("mainnet-adhoc/VerifiableFactory.json"),
  "v2/RegistryUpgradeSet": v2Deployment("mainnet/RegistryUpgradeSet.json"),
  "v2/RootRegistry": v2Deployment("mainnet/RootRegistry.json"),
  "v2/RootBatchRegistrar": v2Deployment("mainnet/RootBatchRegistrar.json"),
  "v2/ETHRegistry": v2Deployment("mainnet/ETHRegistry.json"),
  "v2/DNSSECGatewayProvider": v2Deployment("mainnet/DNSSECGatewayProvider.json"),
  "v2/DNSTXTResolver": v2Deployment("mainnet/DNSTXTResolver.json"),
  "v2/ENSV1Resolver": v2Deployment("mainnet/ENSV1Resolver.json"),
  "v2/ENSV2Resolver": v2Deployment("mainnet/ENSV2Resolver.json"),
  "v2/DNSAliasResolver": v2Deployment("mainnet/DNSAliasResolver.json"),
  // The DNSTLDResolver redeployed in `mainnet-adhoc`, which mainnet's DNS TLDs now name, and the original one.
  "v2/DNSTLDResolver": v2Deployment("mainnet-adhoc/DNSTLDResolver.json"),
  "v2/DNSTLDResolverOriginal": v2Deployment("mainnet/DNSTLDResolver.json"),
  "v2/TemporaryDNSRegistrar": v2Deployment("mainnet-adhoc/TemporaryDNSRegistrar.json"),
  "v2/PermissionedResolverImpl": v2Deployment("mainnet/PermissionedResolverImpl.json"),
  // Mainnet's current UserRegistryImpl (2026-11-17), and the one registries created before still run.
  "v2/UserRegistryImpl": v2Deployment("mainnet-adhoc/UserRegistryImpl.json"),
  "v2/UserRegistryImplPrevious": v2Deployment("mainnet-adhoc-redeploy-20261117/UserRegistryImpl.json"),
  "v2/Graveyard": v2Deployment("mainnet/Graveyard.json"),
  "v2/PublicResolverV2": v2Deployment("mainnet/PublicResolverV2.json"),
  "v2/PublicResolverSet": v2Deployment("mainnet/PublicResolverSet.json"),
  "v2/StandardRentPriceOracle": v2Deployment("mainnet/StandardRentPriceOracle.json"),
  "v2/ETHRegistrar": v2Deployment("mainnet/ETHRegistrar.json"),
  "v2/ETHRenewerV1": v2Deployment("mainnet/ETHRenewerV1.json"),
  "v2/UnlockedMigrationController": v2Deployment("mainnet/UnlockedMigrationController.json"),
  "v2/WrapperRegistryImpl": v2Deployment("mainnet/WrapperRegistryImpl.json"),
  "v2/LockedMigrationControllerImplementation": v2Deployment("mainnet/LockedMigrationController_Implementation.json"),
  "v2/LockedMigrationControllerProxy": v2Deployment("mainnet/LockedMigrationController_Proxy.json"),
  "v2/BatchRegistrar": v2Deployment("mainnet/BatchRegistrar.json"),
  "v2/MigrationHelper": v2Deployment("mainnet/MigrationHelper.json"),
  "v2/UniversalHelper": v2Deployment("mainnet/UniversalHelper.json"),
  "v2/UniversalResolverV1": v2Deployment("mainnet/UniversalResolverV1.json"),
  "v2/UniversalResolverV2": v2Deployment("mainnet/UniversalResolverV2.json"),
  "v2/UpgradableUniversalResolverProxy": v2Deployment("mainnet/UpgradableUniversalResolverProxy.json"),
  "v2/ManagedUniversalResolverProxy": v2Deployment("mainnet/ManagedUniversalResolverProxy.json"),
  "v2/DefaultReverseRegistrarAdapter": v2Deployment("mainnet/DefaultReverseRegistrarAdapter.json"),
  "v2/ReverseRegistrarAdapter": v2Deployment("mainnet/ReverseRegistrarAdapter.json"),
  "v2/MockDNSSEC": v2Build("project/test/mocks/MockDNSSEC.sol:MockDNSSEC"),

  // HCA. The intent executor mock stands in for Rhinestone's executor and gas-refund paymaster, as in upstream's
  // local devnet.
  "hca/StandaloneHCAFactory": v2Deployment("mainnet/StandaloneHCAFactory.json"),
  "hca/HCAOwnerAndSessionValidator": v2Deployment("mainnet/HCAOwnerAndSessionValidator.json"),
  "hca/HCAUpgradeSet": v2Deployment("mainnet/HCAUpgradeSet.json"),
  "hca/StandaloneHCAImplementation": v2Deployment("mainnet/StandaloneHCAImplementation.json"),
  // Exposes the validator's internal session hashing, compiled with the validator's own build.
  "hca/HCASessionHashes": {
    kind: "build",
    repository: "contracts-v2",
    buildInfo: "contracts/deployments/mainnet/build-info/solc-0_8_27-9e5faa7f2aaf00def424dc2de8100f7e8bd7e87b.json",
    contract: "project/test/HCASessionHashes.sol:HCASessionHashes",
    local: { "project/test/HCASessionHashes.sol": "HCASessionHashes.sol" }
  },
  "hca/MockRegistrationIntentExecutor": {
    kind: "build",
    repository: "contracts-v2",
    // The Sepolia build that compiled an earlier version of this mock has all its imports.
    buildInfo:
      "contracts/deployments/sepolia-20260730-r1/build-info/solc-0_8_27-2da25a2437eac09dce5c3f816658f332e03c72a5.json",
    contract: "project/test/mocks/MockRegistrationIntentExecutor.sol:MockRegistrationIntentExecutor",
    add: {
      "project/test/mocks/MockRegistrationIntentExecutor.sol": "contracts/test/mocks/MockRegistrationIntentExecutor.sol"
    }
  },

  // Sepolia's builds where their creation code differs from mainnet's, for the Sepolia devnet.
  "sepolia/DNSAliasResolver": v2Deployment("sepolia/DNSAliasResolver.json"),
  "sepolia/DNSTLDResolver": v2Deployment("sepolia/DNSTLDResolver.json"),
  "sepolia/DNSTXTResolver": v2Deployment("sepolia/DNSTXTResolver.json"),
  "sepolia/DefaultReverseRegistrarAdapter": v2Deployment("sepolia/DefaultReverseRegistrarAdapter.json"),
  "sepolia/ENSV1Resolver": v2Deployment("sepolia/ENSV1Resolver.json"),
  "sepolia/ENSV2Resolver": v2Deployment("sepolia/ENSV2Resolver.json"),
  "sepolia/ETHRegistrar": v2Deployment("sepolia/ETHRegistrar.json"),
  "sepolia/ETHRegistry": v2Deployment("sepolia/ETHRegistry.json"),
  "sepolia/Graveyard": v2Deployment("sepolia/Graveyard.json"),
  "sepolia/LabelStore": v2Deployment("sepolia/LabelStore.json"),
  "sepolia/LockedMigrationControllerImplementation": v2Deployment(
    "sepolia/LockedMigrationController_Implementation.json"
  ),
  "sepolia/MigrationHelper": v2Deployment("sepolia/MigrationHelper.json"),
  "sepolia/PermissionedResolverImpl": v2Deployment("sepolia/PermissionedResolverImpl.json"),
  "sepolia/PublicResolverV2": v2Deployment("sepolia/PublicResolverV2.json"),
  "sepolia/ReverseRegistrarAdapter": v2Deployment("sepolia/ReverseRegistrarAdapter.json"),
  "sepolia/RootRegistry": v2Deployment("sepolia/RootRegistry.json"),
  "sepolia/TemporaryDNSRegistrar": v2Deployment("sepolia/TemporaryDNSRegistrar.json"),
  "sepolia/UniversalHelper": v2Deployment("sepolia/UniversalHelper.json"),
  "sepolia/UniversalResolverV1": v2Deployment("sepolia/UniversalResolverV1.json"),
  "sepolia/UniversalResolverV2": v2Deployment("sepolia/UniversalResolverV2.json"),
  "sepolia/UnlockedMigrationController": v2Deployment("sepolia/UnlockedMigrationController.json"),
  "sepolia/UserRegistryImpl": v2Deployment("sepolia/UserRegistryImpl.json"),
  "sepolia/VerifiableFactory": v2Deployment("sepolia/VerifiableFactory.json"),
  "sepolia/WrapperRegistryImpl": v2Deployment("sepolia/WrapperRegistryImpl.json"),
  "sepolia/HCAOwnerAndSessionValidator": v2Deployment("sepolia/HCAOwnerAndSessionValidator.json"),
  "sepolia/StandaloneHCAFactory": v2Deployment("sepolia/StandaloneHCAFactory.json"),
  "sepolia/StandaloneHCAImplementation": v2Deployment("sepolia/StandaloneHCAImplementation.json"),
  // The session hashing of Sepolia's validator, which signs under the "ENS HCA Authorization" domain (#498).
  "sepolia/HCASessionHashes": {
    kind: "build",
    repository: "contracts-v2",
    buildInfo: "contracts/deployments/sepolia/build-info/solc-0_8_27-d18f6c2b257d96b4d7919cff384529da197d0256.json",
    contract: "project/test/HCASessionHashes.sol:HCASessionHashes",
    local: { "project/test/HCASessionHashes.sol": "HCASessionHashes.sol" }
  }
}
