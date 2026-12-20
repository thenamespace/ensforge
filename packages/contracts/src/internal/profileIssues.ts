import { isAddress } from "viem"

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
  V2PaymentTokens,
  V2VerifiableFactories,
  VerifiableFactory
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
  optional: ["wrappedEthRegistrarController", "defaultReverseResolver"]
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

// The factories of account-deployed proxies are objects; the rest are addresses.
const verifiableFactoryKeys = {
  consumers: {
    required: ["wrapperRegistry", "lockedMigrationController", "hcaOwnerAndSessionValidator"],
    optional: []
  } satisfies Keys<Omit<V2VerifiableFactories, "resolvers" | "userRegistries" | "hcas">>,
  factory: { required: ["address", "proxyLogic"], optional: [] } satisfies Keys<VerifiableFactory>
} as const

const optionalV2Groups: ReadonlyArray<string> = ["dns", "hca", "paymentTokens"]

const capabilityValues = {
  resolutionErrorWrapping: [true, false],
  wrapperRegistryInitializer: ["explicit", "fuse-derived"],
  wrapperRegistryEmancipation: ["static", "role-derived"],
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

// Checksums are not enforced: a custom profile may write addresses in any case.
const isAddressValue = (value: unknown): boolean => typeof value === "string" && isAddress(value, { strict: false })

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
    } else if (value !== undefined && !isAddressValue(value)) {
      issues.push(`${path}.${key} must be a 0x-prefixed 20-byte address`)
    }
  }

  return issues
}

const identityIssues = (path: string, deployment: V1 | V2, chainId: number, protocol: string): Array<string> => {
  const issues: Array<string> = []
  if (typeof deployment.id !== "string" || deployment.id.length === 0) {
    issues.push(`${path}.id must be a non-empty string`)
  }
  if (deployment.chainId !== chainId) issues.push(`${path}.chainId must equal the profile chainId ${chainId}`)
  if (deployment.protocol !== protocol) issues.push(`${path}.protocol must be "${protocol}"`)
  if (!["active", "beta", "legacy"].includes(deployment.status)) {
    issues.push(`${path}.status must be active, beta or legacy`)
  }

  return issues
}

// Every string leaf of a namespace that looks like an address must be one; the types check the shapes.
const addressIssues = (path: string, value: object): Array<string> =>
  Object.entries(value).flatMap(([key, child]) => {
    if (typeof child === "string" && child.startsWith("0x") && !isAddressValue(child)) {
      return [`${path}.${key} must be a 0x-prefixed 20-byte address`]
    }

    return typeof child === "object" && child !== null ? addressIssues(`${path}.${key}`, child) : []
  })

/**
 * Every problem in `profile`, in the order the checks run.
 *
 * @internal
 */
export const profileIssues = (profile: Profile): ReadonlyArray<string> => {
  const { chainId, namespaces, v1, v2 } = profile
  const issues: Array<string> = []

  if (typeof profile.name !== "string" || profile.name.length === 0) issues.push("name must be a non-empty string")
  if (!Number.isSafeInteger(chainId) || chainId <= 0) issues.push("chainId must be a positive integer")
  if (v1 === undefined && v2 === undefined) issues.push("at least one of v1 and v2 is required")

  if (v1 !== undefined) {
    issues.push(
      ...identityIssues("v1", v1, chainId, "v1"),
      ...groupIssues("v1.contracts", v1.contracts, v1ContractKeys)
    )
    for (const key of ["legacyPublicResolvers", "frozenPublicResolvers", "extendedDnsResolvers"] as const) {
      const addresses: unknown = v1[key]
      if (addresses !== undefined && !(Array.isArray(addresses) && addresses.every(isAddressValue))) {
        issues.push(`v1.${key} must be an array of 0x-prefixed 20-byte addresses`)
      }
    }
  }

  if (v2 !== undefined) {
    issues.push(...identityIssues("v2", v2, chainId, "v2"))
    for (const [group, keys] of Object.entries(v2GroupKeys)) {
      const value: unknown = Reflect.get(v2, group)
      if (value !== undefined || !optionalV2Groups.includes(group)) {
        issues.push(...groupIssues(`v2.${group}`, value, keys))
      }
    }

    const earlier: unknown = v2.earlierImplementations
    if (earlier !== undefined) {
      const builds: unknown = typeof earlier === "object" && earlier !== null
        ? Reflect.get(earlier, "userRegistry")
        : undefined
      const valid = Array.isArray(builds) &&
        builds.every((build: unknown) =>
          typeof build === "object" && build !== null && isAddressValue(Reflect.get(build, "address"))
          && typeof Reflect.get(build, "acceptsAnyUpgrade") === "boolean"
        )
      if (!valid) {
        issues.push("v2.earlierImplementations.userRegistry must be an array of { address, acceptsAnyUpgrade }")
      }
    }

    const factories: unknown = v2.verifiableFactories
    if (typeof factories !== "object" || factories === null) {
      issues.push("v2.verifiableFactories must be an object")
    } else {
      const { resolvers, userRegistries, hcas, ...consumers } = factories as { readonly [key: string]: unknown }
      issues.push(
        ...groupIssues("v2.verifiableFactories.resolvers", resolvers, verifiableFactoryKeys.factory),
        ...groupIssues("v2.verifiableFactories.userRegistries", userRegistries, verifiableFactoryKeys.factory),
        ...groupIssues("v2.verifiableFactories.hcas", hcas, verifiableFactoryKeys.factory),
        ...groupIssues("v2.verifiableFactories", consumers, verifiableFactoryKeys.consumers)
      )
    }

    const capabilities: unknown = v2.capabilities
    if (typeof capabilities !== "object" || capabilities === null) {
      issues.push("v2.capabilities is required")
    } else {
      for (const [flag, allowed] of Object.entries(capabilityValues)) {
        if ((allowed as ReadonlyArray<unknown>).includes(Reflect.get(capabilities, flag))) continue
        issues.push(
          `v2.capabilities.${flag} must be one of ${allowed.map((value) => JSON.stringify(value)).join(", ")}`
        )
      }
    }
  }

  if (typeof namespaces !== "object" || namespaces === null) {
    if (namespaces !== undefined) issues.push("namespaces must be an object")
    return issues
  }
  for (const [id, deployment] of Object.entries(namespaces) as Array<[string, unknown]>) {
    const path = `namespaces.${id}`
    if (!namespaceIds.includes(id)) {
      issues.push(`${path} is not a known namespace`)
    } else if (typeof deployment === "object" && deployment !== null) {
      if (Reflect.get(deployment, "ensChainId") !== chainId) {
        issues.push(`${path}.ensChainId must equal the profile chainId ${chainId}`)
      }
      issues.push(...addressIssues(path, deployment))
    } else if (deployment !== undefined) {
      issues.push(`${path} must be an object`)
    }
  }

  return issues
}
