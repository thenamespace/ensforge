/**
 * ENS deployment profiles: the ENSv1 and ENSv2 contract addresses on each supported chain. Each profile also says
 * what behaviour differs between deployments, which L2 namespaces they resolve, and where the addresses come from.
 *
 * **Example** (Reading an address)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * Deployments.mainnet.v2.contracts.ethRegistry // => "0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2"
 * Deployments.get({ chainId: 11155111 })?.name // => "sepolia"
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */
import {
  mainnetL2ReverseRegistrars as mainnetL2s,
  testnetL2ReverseRegistrars as testnetL2s
} from "./deployments/l2ReverseRegistrars.ts"
import { mainnetV1 } from "./deployments/mainnetV1.ts"
import { mainnetV2 } from "./deployments/mainnetV2.ts"
import {
  basenames,
  celonames,
  durin,
  linea,
  namespace,
  offchainProviders as providers
} from "./deployments/namespaces.ts"
import type { NamespaceId, OffchainProvider } from "./deployments/namespaceTypes.ts"
import { sepoliaV1 } from "./deployments/sepoliaV1.ts"
import { sepoliaV2 } from "./deployments/sepoliaV2.ts"
import type { DeployedContract, Profile } from "./deployments/types.ts"
import { contractAt } from "./internal/contractAt.ts"
import { profileIssues } from "./internal/profileIssues.ts"

export * from "./deployments/namespaceTypes.ts"
export * from "./deployments/types.ts"

/**
 * ENSv1 and ENSv2 on Ethereum mainnet, and the L2 namespaces mainnet resolves.
 *
 * **Details**
 *
 * ENSv1 is `legacy`: since the ENSv2 cutover its controllers no longer register or renew `.eth` names. Its addresses
 * remain for reading names that have not migrated.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const mainnet = {
  name: "mainnet",
  chainId: 1,
  v1: mainnetV1,
  v2: mainnetV2,
  namespaces: {
    basenames: basenames.mainnet,
    linea: linea.mainnet,
    celonames: celonames.mainnet,
    durin: durin.mainnet,
    namespace: namespace.mainnet
  }
} as const satisfies Profile

/**
 * ENSv1 and ENSv2 on Sepolia, and the L2 namespaces Sepolia resolves.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const sepolia = {
  name: "sepolia",
  chainId: 11155111,
  v1: sepoliaV1,
  v2: sepoliaV2,
  namespaces: {
    basenames: basenames.testnet,
    linea: linea.testnet,
    durin: durin.testnet,
    namespace: namespace.testnet
  }
} as const satisfies Profile

const builtIn: ReadonlyArray<Profile> = [mainnet, sepolia]

/**
 * The built-in profile of a chain, or `undefined` when ensforge ships none.
 *
 * **Example** (Looking up a chain)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * Deployments.get({ chainId: 1 })?.v1?.contracts.registry // => "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e"
 * Deployments.get({ chainId: 31337 }) // => undefined
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const get = (options: { readonly chainId: number }): Profile | undefined =>
  builtIn.find((profile) => profile.chainId === options.chainId)

/**
 * The built-in profiles.
 *
 * **Example** (Listing supported chains)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * Deployments.list().map((profile) => profile.chainId) // => [1, 11155111]
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const list = (): ReadonlyArray<Profile> => builtIn

/**
 * The role `address` plays in the ENS deployments of a chain, or `null` when it is not one of their contracts.
 *
 * **Details**
 *
 * Pass `chainId` for a built-in profile or `profile` for a custom one (a devnet or fork). The match ignores case. An
 * address that plays several roles is described by the first: ENSv2 before ENSv1, and a deployment's `contracts`
 * before its other groups. A chain without a built-in profile describes nothing.
 *
 * **Example** (Naming contracts in a transaction history)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * const registry = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e"
 *
 * const described = Deployments.describe({ chainId: 1, address: registry })
 *
 * described?.contract // => "registry"
 * described?.deployment // => "mainnet-v1"
 * Deployments.describe({ profile: Deployments.sepolia, address: registry })?.deployment // => "sepolia-v1"
 * Deployments.describe({ chainId: 1, address: "0x0000000000000000000000000000000000000001" }) // => null
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const describe = (
  options:
    & { readonly address: string }
    & (
      | { readonly chainId: number; readonly profile?: undefined }
      | { readonly profile: Profile; readonly chainId?: undefined }
    )
): DeployedContract | null => {
  const profile = options.profile ?? get({ chainId: options.chainId })

  return profile === undefined ? null : contractAt(profile, options.address)
}

/**
 * The L2 namespaces by ID: names whose owner, expiry and records live on an L2, not on the ENS chain.
 *
 * **Details**
 *
 * `basenames`, `linea` and `celonames` each serve one parent name. `durin` and `namespace` serve any parent whose ENS
 * resolver is theirs, and that resolver names the L2 a parent uses. Durin is experimental upstream.
 *
 * **Example** (Reading the Basenames registrar)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * Deployments.namespaces.basenames.mainnet.chainId // => 8453
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const namespaces = { basenames, linea, celonames, durin, namespace } as const

/**
 * The L2 namespace of `profile` whose ENS resolver is `resolver`, or `undefined` when none uses it.
 *
 * **Details**
 *
 * `resolver` is the resolver of a parent name in the ENS deployment `profile` describes. Matching the resolver, not
 * the name, also finds every Durin and Namespace parent.
 *
 * **Example** (Finding the namespace of a parent name)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * const resolver = "0xde9049636F4a1dfE0a64d1bFe3155C0A14C54F31"
 *
 * Deployments.namespaceOf({ profile: Deployments.mainnet, resolver }) // => "basenames"
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const namespaceOf = (options: {
  readonly profile: Profile
  readonly resolver: string
}): NamespaceId | undefined => {
  const resolver = options.resolver.toLowerCase()
  const table = options.profile.namespaces ?? {}
  const candidates: ReadonlyArray<readonly [NamespaceId, ReadonlyArray<string>]> = [
    ["basenames", table.basenames === undefined ? [] : [table.basenames.l1Resolver]],
    ["linea", table.linea === undefined ? [] : [table.linea.l1Resolver]],
    ["celonames", table.celonames === undefined ? [] : [table.celonames.l1Resolver]],
    ["durin", table.durin === undefined ? [] : [table.durin.l1Resolver]],
    ["namespace", table.namespace === undefined ? [] : Object.values(table.namespace.hybridResolvers)]
  ]

  return candidates.find(([, resolvers]) => resolvers.some((address) => address.toLowerCase() === resolver))?.[0]
}

/**
 * The off-chain providers on Ethereum mainnet, by ID, with their status: their gateways as checked on 2026-11-19 and
 * their parent names on 2026-12-21. A name under one of their resolvers resolves through CCIP-Read; its owner and
 * expiry are not on any chain.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const offchainProviders: typeof providers = providers

/**
 * The off-chain provider that owns `resolver` on the ENS chain `chainId`, or `undefined`.
 *
 * **Example** (Identifying cb.id's resolver)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * const resolver = "0x1934FC75aD10d7eEd51dc7A92773cAc96A06BE56"
 *
 * Deployments.offchainProvider({ chainId: 1, resolver })?.id // => "coinbase"
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const offchainProvider = (options: {
  readonly chainId: number
  readonly resolver: string
}): OffchainProvider | undefined => {
  const resolver = options.resolver.toLowerCase()
  return Object.values(offchainProviders).find((provider: OffchainProvider) =>
    provider.ensChainId === options.chainId
    && provider.resolvers.some((address) => address.toLowerCase() === resolver)
  )
}

/**
 * The ENSv1 `L2ReverseRegistrar` of each mainnet L2, by chain ID: where an address sets its primary name for that
 * chain (`<coinType>.reverse`), read through Ethereum mainnet. Its ABI is `Abis.v1.l2ReverseRegistrar`.
 *
 * **Details**
 *
 * Every mainnet L2 shares one address, so one signed name claim covers all of them.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const mainnetL2ReverseRegistrars: typeof mainnetL2s = mainnetL2s

/**
 * The ENSv1 `L2ReverseRegistrar` of each testnet L2, by chain ID, read through Sepolia. Every one shares one address.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const testnetL2ReverseRegistrars: typeof testnetL2s = testnetL2s

/**
 * The ENSv1 `L2ReverseRegistrar` of every chain it is deployed on, by chain ID: {@link mainnetL2ReverseRegistrars}
 * and {@link testnetL2ReverseRegistrars} together.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const l2ReverseRegistrars = { ...mainnetL2s, ...testnetL2s } as const

/**
 * Every problem in a profile, or an empty array when it is valid.
 *
 * **Details**
 *
 * Checks that the chain IDs agree, that every required contract group and address is present and well-formed, and
 * that every capability has a known value. It does not read the chain.
 *
 * **Example** (Checking a devnet profile)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * const fork = { ...Deployments.mainnet, chainId: 31337 }
 *
 * Deployments.issues(Deployments.mainnet) // => []
 * Deployments.issues(fork)[0] // => "v1.chainId must equal the profile chainId 31337"
 * ```
 *
 * @stability stable
 * @category validation
 * @since 1.3.0
 */
export const issues = (profile: Profile): ReadonlyArray<string> => profileIssues(profile)

/**
 * The error {@link defineUnsafe} throws, with every problem found in the profile.
 *
 * **Details**
 *
 * The package does not depend on Effect, so this is a plain `Error`. Its `_tag` lets Effect code catch it by tag.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidProfileError extends Error {
  override readonly name = "InvalidProfileError"
  readonly _tag = "InvalidProfileError"
  readonly issues: ReadonlyArray<string>

  constructor(options: { readonly issues: ReadonlyArray<string> }) {
    super(`Invalid ENS deployment profile:\n${options.issues.map((issue) => `- ${issue}`).join("\n")}`)
    this.issues = options.issues
  }
}

/**
 * Whether `u` is an {@link InvalidProfileError}.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isInvalidProfileError = (u: unknown): u is InvalidProfileError => u instanceof InvalidProfileError

/**
 * Returns a custom profile (a devnet, a fork, a chain ensforge does not ship) unchanged when it is valid.
 *
 * **Details**
 *
 * Throws an {@link InvalidProfileError} listing every problem {@link issues} finds. Use {@link issues} to check a
 * profile without throwing.
 *
 * **Example** (Defining a fork of mainnet)
 *
 * ```ts import.meta.vitest
 * import { Deployments } from "@ensforge/contracts"
 *
 * const fork = Deployments.defineUnsafe({ ...Deployments.mainnet, name: "fork" })
 *
 * fork.chainId // => 1
 * ```
 *
 * @stability stable
 * @category unsafe
 * @since 1.3.0
 */
export const defineUnsafe = <const P extends Profile>(profile: P): P => {
  const found = profileIssues(profile)
  if (found.length > 0) throw new InvalidProfileError({ issues: found })
  return profile
}
