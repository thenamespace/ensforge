import type { V2 } from "./types.ts"

/**
 * ENSv2 on Sepolia at contracts-v2 v2.0.2, redeployed on 2026-12-07 (#511).
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/deployments/sepolia/addresses.md
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const sepoliaV2 = {
  id: "sepolia-v2",
  chainId: 11155111,
  protocol: "v2",
  status: "active",
  contracts: {
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    universalHelper: "0x11965C28990F0004Ee4BC83A00421Bd6E1B8e4f1",
    rootRegistry: "0x256E2630f8d137066320Be9c5cD8fa9766E428F0",
    ethRegistry: "0x8883AD83d864B980E4E59616064435a3E4e13Da0",
    ethRegistrar: "0xCb652D346b20CddECcae9083Bcf4B3A0a7999E4c",
    rentPriceOracle: "0xf8Ab1Ff8590e48577AA37932efE504A68Af79998",
    ensV2Resolver: "0x81CDBB344f99A3467F0C1E00A6a14b4998a68b11",
    publicResolver: "0x744dA9061F3Bfb2e4FBfBC76d312B590126b471C",
    verifiableFactory: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
    labelStore: "0xE27bE035DF66c5B480f518b583A80B154A6d70a8",
    contractNamer: "0x6f29fF272c31f69F2AE7F203B53Aa078ff2059c5",
    reverseRegistrarAdapter: "0xd882ee8e4FAE38eB6BA86dfb7C858c57a7548550",
    defaultReverseRegistrarAdapter: "0x5ACBA9eC61155bB73399fd10db66Dd480419B9Fa"
  },
  implementations: {
    universalResolver: "0x9DbC433205FB8611Bd8A31D1B7D851e29A3E02ee",
    universalResolverV1: "0x1a5865C41a14A0865A5465D97C4c6168a12516d7",
    permissionedResolver: "0x2D686e0a740E7bAE291e2eBb342f0222a1cCFE9c",
    userRegistry: "0xFBF40D9Eb1938c88609144C0307343A0fF42D1F1",
    wrapperRegistry: "0x5e3F47539C2f3792a8eBF71E420F957dDf07f5DC",
    contractNamer: "0x4F4b7776329d683F8b38C11f387eC24Ffe1E904e"
  },
  // contracts-v2's replaced records, newest first, then two the ENS Explorer lists that contracts-v2 does not record.
  // `canUpgradeFrom` of the latest implementation rejects all eight; the builds before contracts-v2 #487 accept an
  // upgrade from any implementation, and 0xEa93…F702 has no `canUpgradeFrom` (read on 2026-12-21).
  earlierImplementations: {
    userRegistry: [
      // sepolia-20261001-r1-adhoc
      { address: "0x0822d199699f0a9D378617817a1439663234a126", acceptsAnyUpgrade: false },
      // sepolia-20261001-r1
      { address: "0x9BD8a88719068D09ecee662f36C0E3856708366a", acceptsAnyUpgrade: true },
      // sepolia-20260915-r1
      { address: "0xA80338aAA8D23831cEa25E858D1774534aBb0263", acceptsAnyUpgrade: true },
      // sepolia-20260730-r1
      { address: "0x624a25d67B59D587752EbEc8DdeD8827dAe52050", acceptsAnyUpgrade: true },
      // sepolia-20260629-r1
      { address: "0x840Fa461059862Ea466A711E8C98c8dE732061C0", acceptsAnyUpgrade: true },
      // sepolia-official-v1-20260525-r2
      { address: "0x0F99e7Ea74903AfCB7224d0354fD7428A6f92917", acceptsAnyUpgrade: true },
      { address: "0xb146A81b83Ac63065aeAFA16F25971f70176143E", acceptsAnyUpgrade: true },
      { address: "0xEa93AFf7375E8176053ab6ab36B57cab53CbF702", acceptsAnyUpgrade: false }
    ]
  },
  migration: {
    ensV1Resolver: "0x551480F1492C616526BaDad2C84AE3E13524C9f6",
    ethRenewerV1: "0x1dEB5C9fBaeEAF507A812c955C62f456f439561C",
    unlockedMigrationController: "0x2EF97622168416501795149d14Ca7c7ae9f5BD47",
    // Proxy; the implementation is 0xA882D806B6157aF58884e3C89eCa458eEea92B17.
    lockedMigrationController: "0x9D922711A70A824c56aEeBF23CEe08b016779D7F",
    migrationHelper: "0x20abFAC81b953Bf291422E167BD30De978c9a0Af",
    graveyard: "0x561645a7A1a12DA2224FcaFbCE6f53BA12aA38D6",
    publicResolverSet: "0xBEc5CDa9e4fA356680779Ef7a7A94b7743A0a56E",
    registryUpgradeSet: "0xDd03050e430610faA55c0DA52eb6577fA03279c3"
  },
  infrastructure: {
    ensUriRenderer: "0xE0e7b79388A30Dfc4B7c32Dc6e9679bE35a732b7",
    boxedEnsUriRenderer: "0x22F0E42acC9E5348C7029bb2B43DDDDd9BeE16F6",
    managedUniversalResolverProxy: "0x6d80F2172CFdEc5730fE683860C33d26fC42e6F1",
    batchRegistrar: "0xd8b9a9238DF9B3624089dEC79ddD2eBe43F668b9",
    rootBatchRegistrar: "0x4FB3A04E33f403bb2A9598091f73B72f3e6eF662"
  },
  dns: {
    tldResolver: "0x03c022AD16fAC585aa876572Dc57834DbFDdB51F",
    aliasResolver: "0x9F86C1Ae1a76B24C052d5a8600Bd91B0E24E650B",
    txtResolver: "0x132A93Ab3088fa1Afd9898D54473D8fe09E71d13",
    gatewayProvider: "0xc0f6d3f874ae97639895A4392C80aEC3B1f25F1b",
    temporaryRegistrar: "0x63f2E39cE06851185EbA8cD85D7a2ca249A35d63"
  },
  hca: {
    ownerAndSessionValidator: "0xD7B6F9a5778354791184EBdaC88C68e8D737730a",
    upgradeSet: "0xA927f37240538F30A60ff5DC721741A08C6babd4",
    standaloneFactory: "0x28Fff1372621B49A54f21b68BAa77991BA7AbF5a",
    standaloneImplementation: "0x33A32aecf5309Da11d03bf21478e6B7c41D9F75e",
    // Rhinestone's addresses, read from the validator's immutables on 2026-12-19.
    entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
    intentExecutor: "0x00000000005aD9ce1f5035FD62CA96CEf16AdAAF",
    gasRefundPaymaster: "0x1d7df6Ddc7328Ac827EB4D7f171C60AFB7f9A599"
  },
  // ENS's mock stablecoins, which the StandardRentPriceOracle accepts (checked on 2026-12-20). It also accepts Circle's
  // Sepolia USDC (`0x1c7D4B19…7238`) at the same ratio; `usdc` stays ENS's mock.
  paymentTokens: {
    dai: "0x2a1Bbd2b307672E848De4b3de9360B0E3407155e",
    usdc: "0xF1ec463D35890E30A0cC58250DB3D10Da59966D6"
  },
  // Read from each contract's `VERIFIABLE_FACTORY()` and the factory's `proxyLogic()` on 2026-12-19: Sepolia has one.
  verifiableFactories: {
    resolvers: {
      address: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
      proxyLogic: "0x9F055d8fAec47A2255EEB6fEF42DaC3ee834aFB6"
    },
    userRegistries: {
      address: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
      proxyLogic: "0x9F055d8fAec47A2255EEB6fEF42DaC3ee834aFB6"
    },
    hcas: {
      address: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
      proxyLogic: "0x9F055d8fAec47A2255EEB6fEF42DaC3ee834aFB6"
    },
    wrapperRegistry: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
    lockedMigrationController: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e",
    hcaOwnerAndSessionValidator: "0x85dd30ad2F0aB38a1e30512Ca086F2b64c37Ec2e"
  },
  capabilities: {
    resolutionErrorWrapping: true,
    wrapperRegistryInitializer: "fuse-derived",
    wrapperRegistryEmancipation: "role-derived",
    userRegistryUpgradeGate: true,
    userRegistryRootRenewal: true,
    hcaSameChainSourceRejected: true,
    hcaSessionDomain: "hca",
    hcaContractOwners: false,
    wrapperRegistryMigratableChild: "emancipated"
  },
  provenance: {
    repository: "https://github.com/ensdomains/contracts-v2",
    release: "v2.0.2",
    commit: "567be9ef11cb2820364ef9e07b11487d709e5962",
    builds: {
      default: "solc-0_8_25-2cc3ba2814de29223832020909d06d338737b82d",
      overrides: {
        DNSAliasResolver: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        DNSTLDResolver: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        DefaultReverseRegistrarAdapter: "solc-0_8_25-9efa2d6f9d31a9371ea4edfabfe974d14ae7425f",
        ENSV1Resolver: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        ENSV2Resolver: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        HCAOwnerAndSessionValidator: "solc-0_8_27-d18f6c2b257d96b4d7919cff384529da197d0256",
        LockedMigrationController: "solc-0_8_25-9efa2d6f9d31a9371ea4edfabfe974d14ae7425f",
        MigrationHelper: "solc-0_8_25-9efa2d6f9d31a9371ea4edfabfe974d14ae7425f",
        ReverseRegistrarAdapter: "solc-0_8_25-9efa2d6f9d31a9371ea4edfabfe974d14ae7425f",
        StandaloneHCAFactory: "solc-0_8_27-85434aa139277e947536857ed23d4edc1d79344f",
        StandaloneHCAImplementation: "solc-0_8_27-1e400a66bcdfaf609389c8ac8c7166c61fcaf72b",
        UniversalResolverV1: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        UniversalResolverV2: "solc-0_8_25-feb052dce03cccf5fc1eedfd4aefd0ae84d9a064",
        VerifiableFactory: "solc-0_8_25-9efa2d6f9d31a9371ea4edfabfe974d14ae7425f",
        WrapperRegistryImpl: "solc-0_8_25-0315539a052053b22572a9cc882511943c224bc6"
      }
    },
    documentation: "https://docs.ens.domains/learn/deployments/"
  }
} as const satisfies V2
