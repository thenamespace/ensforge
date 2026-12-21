/**
 * An ensforge client wired to an ENS devnet chain: its deployment profile, its RPC, and no public RPC fallback.
 *
 * @stability unstable
 * @since 1.3.0
 */
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as ConfigError from "@ensforge/sdk/ConfigError"
import * as EffectEnsforge from "@ensforge/sdk/effect/Ensforge"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import type { ContractRef } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Result from "effect/Result"
import { type Chain as ViemChain, http } from "viem"

import type * as DevnetContracts from "./DevnetContracts.ts"
import type { l2Chains } from "./internal/l2Chains.ts"
import * as profile from "./internal/profile.ts"

/**
 * What `deployment` reads of an ENS devnet chain: the `l1` chain of `Mainnet`, `Sepolia`, `V1Live`, `L2` or `Indexed`.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface EnsChain {
  readonly chainId: number
  readonly ensV1: ContractRef.Rehydrated<DevnetContracts.EnsV1>
  readonly ensV2?: ContractRef.Rehydrated<DevnetContracts.EnsV2> | undefined
  readonly cutover?: unknown
}

/**
 * What `make` and `layer` read of an ENS devnet chain: its deployment and where to reach it.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Chain extends EnsChain {
  readonly chain: ViemChain
  readonly rpcUrl: string
  /** The L2 families' Ethereum resolvers, which `Mainnet` and `L2` deploy. */
  readonly l2Families?: ContractRef.Rehydrated<DevnetContracts.L2Families> | undefined
}

/**
 * The `l1` chain of the `L2` devnet, with the L2 families' Ethereum resolvers.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface L1WithFamilies {
  readonly chainId: number
  readonly l2Families: ContractRef.Rehydrated<DevnetContracts.L2Families>
}

/**
 * The L2 chains of the `L2` devnet, each with its families' contracts.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type L2Chains = {
  readonly [chain in keyof typeof l2Chains]: {
    readonly chainId: number
    readonly rpcUrl: string
    readonly l2Namespaces: ContractRef.Rehydrated<DevnetContracts.L2Namespaces>
  }
}

/**
 * The options of `options`, `make` and `layer`: the client's own options, which replace the devnet's, and `l2`.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Options extends Partial<Ensforge.Ensforge.Options> {
  /**
   * The L2 chains of the `L2` devnet: the deployment lists their namespaces and the client reads them. Needs `l1` to
   * be the `L2` devnet's.
   */
  readonly l2?: L2Chains | undefined
}

/**
 * The options of an ensforge client on devnet chain `l1`: the chain, a transport to its RPC, its deployment profile,
 * and no public RPC fallback, so a test never reaches a live network. With `l2`, the deployment lists the L2
 * namespaces and the client reads the L2 chains too. `options` adds to them, such as a signer, or replaces them.
 *
 * **Details**
 *
 * Fails with `ConfigError` (`InvalidOption`) when `l2` is passed with a chain that has no L2 families' resolvers, and
 * (`InvalidDeployment`) when an L2 chain lacks a family it runs.
 *
 * **Example** (Options that sign as Alice)
 *
 * ```ts
 * import { Accounts, DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import * as Result from "effect/Result"
 * import { expect } from "vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("signs as Alice", async ({ l1 }) => {
 *   const options = DevnetClient.options(l1, { account: Accounts.alice })
 *
 *   expect(Result.isSuccess(options)).toBe(true)
 * })
 * ```
 *
 * @stability unstable
 * @category options
 * @since 1.3.0
 */
export const options = (
  l1: Chain,
  options?: Options
): Result.Result<Ensforge.Ensforge.Options, ConfigError.ConfigError> => {
  const { l2, ...client } = options ?? {}
  const transports = Object.fromEntries([
    [l1.chainId, http(l1.rpcUrl)],
    ...Object.values(l2 ?? {}).map((chain) => [chain.chainId, http(chain.rpcUrl)])
  ])
  const clientOptions = (listed?: Deployments.Namespaces): Ensforge.Ensforge.Options => ({
    chain: l1.chain,
    transports,
    deployment: profile.deployment(l1, listed),
    publicRpc: false,
    ...client
  })
  if (l2 === undefined) return Result.succeed(clientOptions())

  if (l1.l2Families === undefined) {
    return Result.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.InvalidOption({
          option: "l2",
          detail: "it needs a chain with the L2 families' resolvers, such as the L2 devnet's `l1`"
        })
      })
    )
  }

  return Result.map(profile.namespaces({ chainId: l1.chainId, l2Families: l1.l2Families }, l2), clientOptions)
}

/**
 * An ensforge client (Promise API) on devnet chain `l1`; see `options`.
 *
 * **Details**
 *
 * Throws the `ConfigError` `options` fails with, as `Ensforge.make` throws one.
 *
 * **Example** (Read a fixture's state in a Vitest test)
 *
 * ```ts
 * import { Name } from "@ensforge/sdk"
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import { expect } from "vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("reads an unwrapped name", async ({ l1 }) => {
 *   const fixture = await l1.fixtures.byId("v1.unwrapped")
 *
 *   const state = await Name.get(DevnetClient.make(l1), { name: fixture.name })
 *
 *   expect(state.kind).toBe("v1-unwrapped")
 * })
 * ```
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const make = (l1: Chain, client?: Options): Ensforge.Ensforge =>
  Ensforge.make(Result.getOrThrow(options(l1, client)))

/**
 * A layer of the ensforge client (Effect API) on devnet chain `l1`; see `options`.
 *
 * **Example** (Read a fixture's state with `@effect/vitest`)
 *
 * ```ts
 * import { assert } from "@effect/vitest"
 * import { Name } from "@ensforge/sdk/effect"
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { Devnet } from "devnet/effect"
 * import { DevnetTest } from "devnet/vitest/effect"
 * import * as Effect from "effect/Effect"
 *
 * DevnetTest.layer(EnsDevnet.Mainnet)("names", (it) => {
 *   it.effect("reads an unwrapped name", () =>
 *     Effect.gen(function*() {
 *       const l1 = yield* Devnet.chain(EnsDevnet.Mainnet, "l1")
 *       const fixture = yield* l1.fixtures.byId("v1.unwrapped")
 *
 *       const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(DevnetClient.layer(l1)))
 *
 *       assert.strictEqual(state.kind, "v1-unwrapped")
 *     }))
 * })
 * ```
 *
 * @stability unstable
 * @category layers
 * @since 1.3.0
 */
export const layer = (
  l1: Chain,
  client?: Options
): Layer.Layer<EffectEnsforge.Ensforge, ConfigError.ConfigError> =>
  Layer.unwrap(Effect.map(Effect.fromResult(options(l1, client)), EffectEnsforge.layer))

/**
 * The L2 namespaces of the `L2` devnet, in `@ensforge/contracts`' shape: the families' Ethereum resolvers on `l1`
 * and their contracts on each L2 chain. Grace periods are mainnet's.
 *
 * **Details**
 *
 * Fails with `ConfigError` (`InvalidDeployment`) when a chain passed for an L2 lacks a family that L2 runs.
 *
 * **Example** (The namespaces of the L2 devnet)
 *
 * ```ts
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { Devnet } from "devnet/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   const l1 = yield* Devnet.chain(EnsDevnet.L2, "l1")
 *   const base = yield* Devnet.chain(EnsDevnet.L2, "base")
 *   const optimism = yield* Devnet.chain(EnsDevnet.L2, "optimism")
 *   const linea = yield* Devnet.chain(EnsDevnet.L2, "linea")
 *   const celo = yield* Devnet.chain(EnsDevnet.L2, "celo")
 *
 *   return DevnetClient.namespaces(l1, { base, optimism, linea, celo })
 * })
 * ```
 *
 * @stability unstable
 * @category deployments
 * @since 1.3.0
 */
export const namespaces: (
  l1: L1WithFamilies,
  l2: L2Chains
) => Result.Result<Deployments.Namespaces, ConfigError.ConfigError> = profile.namespaces

/**
 * The deployment profile of an ENS devnet chain, in `@ensforge/contracts`' shape, for an ensforge client on it.
 *
 * **Details**
 *
 * ENSv1 is `legacy` once the ENSv2 launch ran (`cutover`). With ENSv2, the public Universal Resolver proxy resolves
 * both protocols, as on mainnet. ENSv2 runs its network's builds, so it has that network's capabilities. With
 * `namespaces`, the profile lists the L2 namespaces it resolves.
 *
 * **Example** (The profile of the Mainnet devnet)
 *
 * ```ts
 * import { DevnetClient, EnsDevnet } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import { expect } from "vitest"
 *
 * const test = devnetTest(EnsDevnet.Mainnet)
 *
 * test("the devnet runs ENSv2", async ({ l1 }) => {
 *   expect(DevnetClient.deployment(l1).v2?.status).toBe("active")
 * })
 * ```
 *
 * @stability unstable
 * @category deployments
 * @since 1.3.0
 */
export const deployment: (chain: EnsChain, namespaces?: Deployments.Namespaces) => Deployments.Profile =
  profile.deployment
