import type { NamespaceId } from "../deployments/namespaceTypes.ts"
import type {
  Capabilities,
  Profile,
  V1,
  V1Contracts,
  V2,
  V2Contracts,
  V2Dns,
  V2Hca,
  V2Implementations,
  V2Infrastructure,
  V2Migration,
  V2PaymentTokens
} from "../deployments/types.ts"

type RequiredKeys<Group> = {
  [Key in keyof Group]-?: undefined extends Group[Key] ? never : Key
}[keyof Group]

/** The required and optional keys of an address group: a misspelled or misplaced key fails to compile. */
type Keys<Group> = {
  readonly required: ReadonlyArray<RequiredKeys<Group>>
  readonly optional: ReadonlyArray<Exclude<keyof Group, RequiredKeys<Group>>>
}

const v1ContractKeys = {
  required: [
    "registry",
    "root",
    "baseRegistrar",
    "ethRegistrarController",
    "bulkRenewal",
    "priceOracle",
    "nameWrapper",
    "publicResolver",
    "universalResolver",
    "reverseRegistrar",
    "defaultReverseRegistrar",
    "dnsRegistrar",
    "dnssecOracle",
    "offchainDnsResolver"
  ],
  optional: ["wrappedEthRegistrarController"]
} as const satisfies Keys<V1Contracts>

const v2GroupKeys = {
  contracts: {
    required: [
      "universalResolver",
      "universalHelper",
      "rootRegistry",
      "ethRegistry",
      "ethRegistrar",
      "rentPriceOracle",
      "ensV2Resolver",
      "publicResolver",
      "verifiableFactory",
      "labelStore",
      "contractNamer",
      "reverseRegistrarAdapter",
      "defaultReverseRegistrarAdapter"
    ],
    optional: []
  } satisfies Keys<V2Contracts>,
  implementations: {
    required: ["universalResolver", "permissionedResolver", "userRegistry", "wrapperRegistry", "contractNamer"],
    optional: ["universalResolverV1"]
  } satisfies Keys<V2Implementations>,
  migration: {
    required: [
      "ensV1Resolver",
      "ethRenewerV1",
      "unlockedMigrationController",
      "lockedMigrationController",
      "migrationHelper",
      "graveyard",
      "publicResolverSet",
      "registryUpgradeSet"
    ],
    optional: []
  } satisfies Keys<V2Migration>,
  infrastructure: {
    required: ["batchRegistrar", "rootBatchRegistrar"],
    optional: ["ensUriRenderer", "boxedEnsUriRenderer", "managedUniversalResolverProxy"]
  } satisfies Keys<V2Infrastructure>,
  dns: {
    required: ["tldResolver", "aliasResolver", "txtResolver", "gatewayProvider"],
    optional: ["temporaryRegistrar", "legacyTldResolver"]
  } satisfies Keys<V2Dns>,
  hca: {
    required: [
      "ownerAndSessionValidator",
      "upgradeSet",
      "standaloneFactory",
      "standaloneImplementation",
      "entryPoint",
      "intentExecutor",
      "gasRefundPaymaster"
    ],
    optional: []
  } satisfies Keys<V2Hca>,
  paymentTokens: { required: ["dai", "usdc"], optional: [] } satisfies Keys<V2PaymentTokens>
} as const

const optionalV2Groups: ReadonlyArray<string> = ["dns", "hca", "paymentTokens"]

const capabilityValues = {
  resolutionErrorWrapping: [true, false],
  wrapperRegistryInitializer: ["explicit", "fuse-derived"],
  wrapperRegistryEmancipation: ["static", "role-derived"],
  lockedMigrationRenewal: ["renew-role", "max-expiry"],
  userRegistryUpgradeGate: [true, false],
  userRegistryRootRenewal: [true, false],
  hcaSameChainSourceRejected: [true, false],
  hcaSessionDomain: ["smart-session", "hca"],
  hcaContractOwners: [true, false],
  wrapperRegistryMigratableChild: ["emancipated", "emancipated-with-v1-owner"]
} as const satisfies { readonly [Key in keyof Capabilities]: ReadonlyArray<Capabilities[Key]> }

const namespaceIds: ReadonlyArray<string> = [
  "basenames",
  "linea",
  "celonames",
  "durin",
  "namespace"
] satisfies ReadonlyArray<NamespaceId>

const addressPattern = /^0x[0-9a-fA-F]{40}$/

const isAddress = (value: unknown): boolean => typeof value === "string" && addressPattern.test(value)

const groupIssues = (
  path: string,
  group: unknown,
  keys: { readonly required: ReadonlyArray<string>; readonly optional: ReadonlyArray<string> }
): Array<string> => {
  if (typeof group !== "object" || group === null) return [`${path} must be an object`]

  const issues: Array<string> = []
  for (const key of keys.required) {
    if (Reflect.get(group, key) === undefined) issues.push(`${path}.${key} is required`)
  }
  for (const [key, value] of Object.entries(group)) {
    if (!keys.required.includes(key) && !keys.optional.includes(key)) {
      issues.push(`${path}.${key} is not a known contract`)
    } else if (value !== undefined && !isAddress(value)) {
      issues.push(`${path}.${key} must be a 0x-prefixed 20-byte address`)
    }
  }
  return issues
}

const identityIssues = (path: string, deployment: V1 | V2, chainId: number): Array<string> => {
  const issues: Array<string> = []
  if (typeof deployment.id !== "string" || deployment.id.length === 0) {
    issues.push(`${path}.id must be a non-empty string`)
  }
  if (deployment.chainId !== chainId) issues.push(`${path}.chainId must equal the profile chainId ${chainId}`)
  if (!["active", "beta", "legacy"].includes(deployment.status)) {
    issues.push(`${path}.status must be active, beta or legacy`)
  }
  return issues
}

const v1Issues = (deployment: V1, chainId: number): Array<string> => {
  const issues = identityIssues("v1", deployment, chainId)
  if (deployment.protocol !== "v1") issues.push("v1.protocol must be \"v1\"")
  issues.push(...groupIssues("v1.contracts", deployment.contracts, v1ContractKeys))

  for (const key of ["legacyPublicResolvers", "frozenPublicResolvers"] as const) {
    const addresses: unknown = deployment[key]
    if (addresses !== undefined && !(Array.isArray(addresses) && addresses.every(isAddress))) {
      issues.push(`v1.${key} must be an array of 0x-prefixed 20-byte addresses`)
    }
  }
  return issues
}

const v2Issues = (deployment: V2, chainId: number): Array<string> => {
  const issues = identityIssues("v2", deployment, chainId)
  if (deployment.protocol !== "v2") issues.push("v2.protocol must be \"v2\"")

  for (const [group, keys] of Object.entries(v2GroupKeys)) {
    const value: unknown = Reflect.get(deployment, group)
    if (value === undefined && optionalV2Groups.includes(group)) continue
    issues.push(...groupIssues(`v2.${group}`, value, keys))
  }

  const capabilities: unknown = deployment.capabilities
  if (typeof capabilities !== "object" || capabilities === null) return [...issues, "v2.capabilities is required"]
  for (const [flag, allowed] of Object.entries(capabilityValues)) {
    if (!(allowed as ReadonlyArray<unknown>).includes(Reflect.get(capabilities, flag))) {
      const values = allowed.map((value) => JSON.stringify(value)).join(", ")
      issues.push(`v2.capabilities.${flag} must be one of ${values}`)
    }
  }
  return issues
}

// Every string leaf that looks like an address must be one; the types check the shapes.
const addressIssues = (path: string, value: object): Array<string> =>
  Object.entries(value).flatMap(([key, child]) => {
    const childPath = `${path}.${key}`
    if (typeof child === "string" && child.startsWith("0x") && !isAddress(child)) {
      return [`${childPath} must be a 0x-prefixed 20-byte address`]
    }
    return typeof child === "object" && child !== null ? addressIssues(childPath, child) : []
  })

const namespacesIssues = (table: unknown, chainId: number): Array<string> => {
  if (typeof table !== "object" || table === null) return ["namespaces must be an object"]

  return Object.entries(table).flatMap(([id, deployment]: [string, unknown]) => {
    const path = `namespaces.${id}`
    if (!namespaceIds.includes(id)) return [`${path} is not a known namespace`]
    if (deployment === undefined) return []
    if (typeof deployment !== "object" || deployment === null) return [`${path} must be an object`]
    return [
      ...(Reflect.get(deployment, "ensChainId") === chainId
        ? []
        : [`${path}.ensChainId must equal the profile chainId ${chainId}`]),
      ...addressIssues(path, deployment)
    ]
  })
}

/**
 * Every problem in `profile`, in the order the checks run.
 *
 * @internal
 */
export const profileIssues = (profile: Profile): ReadonlyArray<string> => {
  const issues: Array<string> = []
  if (typeof profile.name !== "string" || profile.name.length === 0) issues.push("name must be a non-empty string")
  if (!Number.isSafeInteger(profile.chainId) || profile.chainId <= 0) issues.push("chainId must be a positive integer")
  if (profile.v1 === undefined && profile.v2 === undefined) issues.push("at least one of v1 and v2 is required")
  if (profile.v1 !== undefined) issues.push(...v1Issues(profile.v1, profile.chainId))
  if (profile.v2 !== undefined) issues.push(...v2Issues(profile.v2, profile.chainId))
  if (profile.namespaces !== undefined) issues.push(...namespacesIssues(profile.namespaces, profile.chainId))
  return issues
}
