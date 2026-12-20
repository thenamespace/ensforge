import { defaultV2BuildInfo, ensContracts, local, type Source, v2Build } from "../Source.ts"

/** Behaviour mocks for states no real contract is in, and the canonical singletons ENS calls. */
export const mocks: { readonly [name: string]: Source } = {
  // From the pinned ENS test suites.
  "mocks/DummyShapeshiftResolver": v2Build(
    `${ensContracts}/universalResolver/mocks/DummyShapeshiftResolver.sol:DummyShapeshiftResolver`
  ),
  "mocks/MockOffchainResolver": v2Build(`${ensContracts}/test/mocks/MockOffchainResolver.sol:MockOffchainResolver`),
  "mocks/DummyExtendedDNSSECResolver": v2Build(
    `${ensContracts}/dnsregistrar/mocks/DummyExtendedDNSSECResolver.sol:DummyExtendedDNSSECResolver`
  ),
  "mocks/DummyNonCCIPAwareResolver": v2Build(
    `${ensContracts}/dnsregistrar/mocks/DummyNonCCIPAwareResolver.sol:DummyNonCCIPAwareResolver`
  ),
  "mocks/DummyLegacyTextResolver": v2Build(
    `${ensContracts}/dnsregistrar/mocks/DummyLegacyTextResolver.sol:DummyLegacyTextResolver`
  ),
  "mocks/MockSmartContractWallet": v2Build(
    `${ensContracts}/test/mocks/MockSmartContractWallet.sol:MockSmartContractWallet`
  ),
  "mocks/MockERC6492WalletFactory": v2Build(
    `${ensContracts}/test/mocks/MockERC6492WalletFactory.sol:MockERC6492WalletFactory`
  ),
  "mocks/ERC1155ReceiverMock": v2Build(`${ensContracts}/wrapper/mocks/ERC1155ReceiverMock.sol:ERC1155ReceiverMock`),
  "mocks/TestNameWrapperReentrancy": v2Build(
    `${ensContracts}/wrapper/test/TestNameWrapperReentrancy.sol:TestNameWrapperReentrancy`
  ),
  "mocks/NameGriefer": v2Build(`${ensContracts}/wrapper/test/NameGriefer.sol:NameGriefer`),
  "mocks/MockOwnable": v2Build(`${ensContracts}/test/mocks/MockOwnable.sol:MockOwnable`),
  "mocks/MockContractNamer": v2Build("project/test/mocks/MockContractNamer.sol:MockContractNamer"),
  "mocks/MockERC20Blacklist": v2Build("project/test/mocks/MockERC20.sol:MockERC20Blacklist"),
  "mocks/MockERC20VoidReturn": v2Build("project/test/mocks/MockERC20.sol:MockERC20VoidReturn"),
  "mocks/MockERC20FalseReturn": v2Build("project/test/mocks/MockERC20.sol:MockERC20FalseReturn"),
  // Not in the mainnet build; compiled on it from the pinned tree.
  "mocks/MockRevertingRegistry": {
    kind: "build",
    repository: "contracts-v2",
    buildInfo: defaultV2BuildInfo,
    contract: "project/test/mocks/MockRevertingRegistry.sol:MockRevertingRegistry",
    add: { "project/test/mocks/MockRevertingRegistry.sol": "contracts/test/mocks/MockRevertingRegistry.sol" }
  },

  // ensforge's own.
  "mocks/HostileContract": local("HostileContract.sol", "HostileContract"),
  "mocks/AvatarToken": local("AvatarToken.sol", "AvatarToken"),
  "mocks/OffchainWriteResolver": local("OffchainWriteResolver.sol", "OffchainWriteResolver"),
  // ERC-7884 writes and signed reads against the gateways' database.
  "mocks/OffchainDatabaseResolver": local("OffchainDatabaseResolver.sol", "OffchainDatabaseResolver"),
  "mocks/GatewayResolver": local("GatewayResolver.sol", "GatewayResolver"),
  // Durin's L1Resolver reads the ENS registry at its mainnet address; this forwards there.
  "mocks/RegistryForwarder": local("RegistryForwarder.sol", "RegistryForwarder"),

  // Canonical singletons devnet's `canonical` module does not place, at their mainnet addresses. ERC-6492's
  // UniversalSigValidator is what ENS's reverse registrars (`SignatureUtils`) call for signatures of accounts not
  // deployed yet.
  "canonical/UniversalSigValidator": { kind: "runtime", address: "0x164af34fAF9879394370C7f09064127C043A35E9" }
}
