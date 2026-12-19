/**
 * The network whose ENSv2 deploy a devnet follows.
 *
 * @internal
 */
export type Network = "mainnet" | "sepolia"

// The contracts whose Sepolia bytecode differs from mainnet's (`scripts/devnetArtifacts/sources/ensV2.ts`).
const sepoliaBuilds = new Set([
  "DNSAliasResolver",
  "DNSTLDResolver",
  "DNSTXTResolver",
  "DefaultReverseRegistrarAdapter",
  "ENSV1Resolver",
  "ENSV2Resolver",
  "ETHRegistrar",
  "ETHRegistry",
  "Graveyard",
  "HCAOwnerAndSessionValidator",
  "HCASessionHashes",
  "LabelStore",
  "LockedMigrationControllerImplementation",
  "MigrationHelper",
  "PermissionedResolverImpl",
  "PublicResolverV2",
  "ReverseRegistrarAdapter",
  "RootRegistry",
  "StandaloneHCAFactory",
  "StandaloneHCAImplementation",
  "TemporaryDNSRegistrar",
  "UniversalHelper",
  "UniversalResolverV1",
  "UniversalResolverV2",
  "UnlockedMigrationController",
  "UserRegistryImpl",
  "VerifiableFactory",
  "WrapperRegistryImpl"
])

/**
 * The artifact `network` runs for `name` (`v2/ETHRegistry`, `hca/StandaloneHCAFactory`): Sepolia's build where it
 * differs, mainnet's otherwise.
 *
 * @internal
 */
export const build = (network: Network, name: string): string => {
  const contract = name.slice(name.indexOf("/") + 1)

  return network === "sepolia" && sepoliaBuilds.has(contract) ? `sepolia/${contract}` : name
}
