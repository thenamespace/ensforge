/**
 * The ensforge client as an Effect service: the same client as the Promise API, provided once to every action.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import type * as ConfigError from "../ConfigError.ts"
import * as Root from "../Ensforge.ts"
import * as internal from "../internal/ensforge/ensforge.ts"

/**
 * A viem client ensforge reads with; see `ViemClient` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ViemClient = Root.ViemClient

/**
 * A viem client as ensforge's options take it; see `ViemClientLike` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ViemClientLike = Root.ViemClientLike

/**
 * Checks whether a value is an ensforge client.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isEnsforge: (u: unknown) => u is Root.Ensforge = Root.isEnsforge

/**
 * A key that changes when the client's chain, deployment, signer account, indexer or block tag does; see
 * `Ensforge.cacheKey` in the Promise API.
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const cacheKey: (ens: Root.Ensforge) => string = Root.cacheKey

/**
 * The version of `@ensforge/sdk` that is running.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const version: string = Root.version

/**
 * The client every Effect action reads: the service identifier, whose value is an `Ensforge` from the Promise API.
 *
 * **Details**
 *
 * Provide it with `Ensforge.layer`, `Ensforge.layerViem`, or `Layer.succeed(Ensforge.Ensforge, ens)` for a client you
 * already made.
 *
 * **Example** (Providing the client)
 *
 * ```ts import.meta.vitest
 * import { Effect } from "effect"
 * import { Ensforge } from "@ensforge/sdk/effect"
 * import { mainnet } from "viem/chains"
 *
 * const program = Effect.gen(function*() {
 *   const ens = yield* Ensforge.Ensforge
 *
 *   return ens.chain.id
 * })
 *
 * Effect.runSync(program.pipe(Effect.provide(Ensforge.layer({ chain: mainnet })))) // => 1
 * ```
 *
 * @stability stable
 * @category services
 * @since 1.3.0
 */
export class Ensforge extends Context.Service<Ensforge, Root.Ensforge>()("@ensforge/sdk/Ensforge") {}

/**
 * Makes an ensforge client; see `Ensforge.make` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = (options: Root.Ensforge.Options): Effect.Effect<Root.Ensforge, ConfigError.ConfigError> =>
  Effect.suspend(() => Effect.fromResult(internal.make(options)))

/**
 * Makes an ensforge client that reads, and signs when it has an account, through an existing viem client; see
 * `Ensforge.fromViem` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromViem = (
  client: Root.ViemClientLike,
  options?: Root.fromViem.Options
): Effect.Effect<Root.Ensforge, ConfigError.ConfigError> =>
  Effect.suspend(() => Effect.fromResult(internal.fromViem(client, options)))

/**
 * A layer that makes the client with `make`.
 *
 * @stability stable
 * @category layers
 * @since 1.3.0
 */
export const layer = (options: Root.Ensforge.Options): Layer.Layer<Ensforge, ConfigError.ConfigError> =>
  Layer.effect(Ensforge, make(options))

/**
 * A layer that makes the client with `fromViem`.
 *
 * @stability stable
 * @category layers
 * @since 1.3.0
 */
export const layerViem = (
  client: Root.ViemClientLike,
  options?: Root.fromViem.Options
): Layer.Layer<Ensforge, ConfigError.ConfigError> => Layer.effect(Ensforge, fromViem(client, options))

/**
 * The viem client the provided ensforge client reads a chain with, the ENS chain's by default; see
 * `Ensforge.viemClient` in the Promise API.
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const viemClient = (
  options?: Root.viemClient.Options
): Effect.Effect<Root.ViemClient, ConfigError.ConfigError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => Effect.fromResult(internal.clientOf(ens, options?.chainId ?? ens.chain.id)))
