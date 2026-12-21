/**
 * The ensforge client of a wagmi app as an Effect service. Kept out of the barrel, so apps without wagmi never load
 * it: import `@ensforge/sdk/effect/Wagmi`.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

import type * as ConfigError from "../ConfigError.ts"
import type * as Root from "../Ensforge.ts"
import * as internal from "../internal/ensforge/wagmi.ts"
import type * as RootWagmi from "../Wagmi.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A wagmi config, the value `createConfig` returns; see `Wagmi.Config` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Config = RootWagmi.Config

/**
 * Makes an ensforge client from a wagmi config; see `Wagmi.fromConfig` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromConfig = (
  config: Config,
  options?: RootWagmi.fromConfig.Options
): Effect.Effect<Root.Ensforge, ConfigError.ConfigError> =>
  Effect.suspend(() => Effect.fromResult(internal.fromConfig(config, options)))

/**
 * A layer that makes the client with `fromConfig`.
 *
 * **Example** (Providing a wagmi app's client)
 *
 * ```ts
 * import { Records } from "@ensforge/sdk/effect"
 * import { layer } from "@ensforge/sdk/effect/Wagmi"
 * import { Effect } from "effect"
 *
 * const url = Records.getText({ name: "nick.eth", key: "url" }).pipe(Effect.provide(layer(wagmiConfig)))
 * ```
 *
 * @stability stable
 * @category layers
 * @since 1.3.0
 */
export const layer = (
  config: Config,
  options?: RootWagmi.fromConfig.Options
): Layer.Layer<Ensforge, ConfigError.ConfigError> => Layer.effect(Ensforge, fromConfig(config, options))
