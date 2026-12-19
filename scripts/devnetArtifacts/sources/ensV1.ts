import { ensContracts, type Source, v1Deployment, v2Build } from "../Source.ts"

/**
 * ENSv1 at ens-contracts v1.7.0 as deployed on mainnet, the DNS contracts redeployed after it, and the older
 * generations mainnet still runs. Contracts whose records carry no bytecode are compiled from the ens-contracts tree
 * contracts-v2 pins.
 */
export const ensV1: { readonly [name: string]: Source } = {
  "v1/ENSRegistry": v2Build(`${ensContracts}/registry/ENSRegistry.sol:ENSRegistry`),
  "v1/ENSRegistryWithFallback": v2Build(`${ensContracts}/registry/ENSRegistryWithFallback.sol:ENSRegistryWithFallback`),
  "v1/Root": v2Build(`${ensContracts}/root/Root.sol:Root`),
  "v1/RootSecurityController": v1Deployment("RootSecurityController"),
  "v1/ReverseRegistrar": v1Deployment("ReverseRegistrar"),
  "v1/BaseRegistrarImplementation": v2Build(
    `${ensContracts}/ethregistrar/BaseRegistrarImplementation.sol:BaseRegistrarImplementation`
  ),
  "v1/RegistrarSecurityController": v1Deployment("RegistrarSecurityController"),
  "v1/OwnedResolver": v2Build(`${ensContracts}/resolvers/OwnedResolver.sol:OwnedResolver`),
  "v1/DummyOracle": v2Build(`${ensContracts}/ethregistrar/DummyOracle.sol:DummyOracle`),
  "v1/ExponentialPremiumPriceOracle": v1Deployment("ExponentialPremiumPriceOracle"),
  "v1/StaticMetadataService": v1Deployment("StaticMetadataService"),
  "v1/NameWrapper": v1Deployment("NameWrapper"),
  "v1/WrappedETHRegistrarController": v1Deployment("WrappedETHRegistrarController"),
  "v1/DefaultReverseRegistrar": v1Deployment("DefaultReverseRegistrar"),
  "v1/ETHRegistrarController": v1Deployment("ETHRegistrarController"),
  "v1/StaticBulkRenewal": v1Deployment("StaticBulkRenewal"),
  "v1/PublicResolver": v1Deployment("PublicResolver"),
  "v1/DefaultReverseResolver": v1Deployment("DefaultReverseResolver"),
  "v1/RSASHA1Algorithm": v1Deployment("RSASHA1Algorithm"),
  "v1/RSASHA256Algorithm": v1Deployment("RSASHA256Algorithm"),
  "v1/P256SHA256Algorithm": v1Deployment("P256SHA256Algorithm"),
  "v1/DummyAlgorithm": v2Build(`${ensContracts}/dnssec-oracle/algorithms/DummyAlgorithm.sol:DummyAlgorithm`),
  "v1/SHA1Digest": v1Deployment("SHA1Digest"),
  "v1/SHA256Digest": v1Deployment("SHA256Digest"),
  "v1/DummyDigest": v2Build(`${ensContracts}/dnssec-oracle/digests/DummyDigest.sol:DummyDigest`),
  // Redeployed after v1.7.0 (#583, #585); mainnet's Root has this registrar as its controller.
  "v1/DNSSECImpl": v1Deployment("DNSSECImpl", "ens-contracts-staging"),
  "v1/OffchainDNSResolver": v1Deployment("OffchainDNSResolver", "ens-contracts-staging"),
  "v1/DNSRegistrar": v1Deployment("DNSRegistrar", "ens-contracts-staging"),
  "v1/SimplePublicSuffixList": v1Deployment("SimplePublicSuffixList"),
  "v1/ExtendedDNSResolver": v1Deployment("ExtendedDNSResolver"),
  "v1/BatchGatewayProvider": v1Deployment("BatchGatewayProvider"),
  "v1/UniversalResolver": v1Deployment("UniversalResolver"),
  "v1/MigrationHelper": v1Deployment("MigrationHelper"),
  // The L2 reverse registrar as deployed on OP Mainnet, at the address it has on every mainnet L2.
  "v1/L2ReverseRegistrar": {
    kind: "deployment",
    repository: "ens-contracts",
    file: "deployments/optimism/L2ReverseRegistrar.json"
  },
  // The 2020 controller that registered unwrapped names until the NameWrapper (recompiled by ens-contracts;
  // behaviour-equivalent to mainnet's 0x283A…).
  "v1/LegacyETHRegistrarController": {
    kind: "deployment",
    repository: "ens-contracts",
    file: "deployments/archive/ETHRegistrarController_mainnet_9380471.sol/ETHRegistrarController_mainnet_9380471.json"
  },

  // The v1.7.0 DNS contracts, which Sepolia's Root still has as its controller.
  "legacy/DNSSECImplV1_7": v1Deployment("DNSSECImpl"),
  "legacy/OffchainDNSResolverV1_7": v1Deployment("OffchainDNSResolver"),
  "legacy/DNSRegistrarV1_7": v1Deployment("DNSRegistrar"),

  // Older ENSv1 generations still observable on mainnet, at their mainnet addresses. Their configuration is plain
  // storage, so they work anywhere once the registries they name exist.
  "legacy/ENSRegistryOld": {
    kind: "runtime",
    address: "0x314159265dd8dbb310642f98f50c066173c1259b",
    abi: "v1/ENSRegistry"
  },
  "legacy/PublicResolver2017": {
    kind: "runtime",
    address: "0x1da022710dF5002339274AaDEe8D58218e9D6AB5",
    abi: "v1/PublicResolver"
  },
  "legacy/PublicResolver2018": {
    kind: "runtime",
    address: "0x5FfC014343cd971B7eb70732021E26C35B744cc4",
    abi: "v1/PublicResolver"
  },
  "legacy/PublicResolver2019": {
    kind: "runtime",
    address: "0x226159d592E2b063810a10Ebf6dcbADA94Ed68b8",
    abi: "v1/PublicResolver"
  },
  "legacy/PublicResolver2020Jan": {
    kind: "runtime",
    address: "0xDaaF96c344f63131acadD0Ea35170E7892d3dfBA",
    abi: "v1/PublicResolver"
  },
  "legacy/PublicResolver2020Feb": {
    kind: "runtime",
    address: "0x4976fb03C32e5B8cfe2b6cCB31c09Ba78EBaBa41",
    abi: "v1/PublicResolver"
  },
  "legacy/ReverseRegistrar2017": {
    kind: "runtime",
    address: "0x9062C0A6Dbd6108336BcBe4593a3D1cE05512069",
    abi: "v1/ReverseRegistrar"
  },
  "legacy/DefaultReverseResolver2017": {
    kind: "runtime",
    address: "0x5fBb459C49BB06083C33109fA4f14810eC2Cf358",
    abi: "v1/PublicResolver"
  },
  "legacy/ReverseRegistrar2020": {
    kind: "runtime",
    address: "0x084b1c3C81545d370f3634392De611CaaBFf8148",
    abi: "v1/ReverseRegistrar"
  },
  "legacy/DefaultReverseResolver2020": {
    kind: "runtime",
    address: "0xA2C122BE93b0074270ebeE7f6b7292C7deB45047",
    abi: "v1/PublicResolver"
  }
}
