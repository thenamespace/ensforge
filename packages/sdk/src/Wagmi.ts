/**
 * The ensforge client of a wagmi app: reads go through wagmi's clients, and writes use the wallet wagmi has
 * connected. Kept out of the barrel, so apps without wagmi never load it: import `@ensforge/sdk/Wagmi`.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import type { getPublicClient } from "wagmi/actions"

import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import * as internal from "./internal/ensforge/wagmi.ts"

/**
 * A wagmi config, the value `createConfig` returns. Taken from `wagmi/actions`, so the declarations ensforge ships never
 * load wagmi's React and TanStack Query types.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Config = Parameters<typeof getPublicClient>[0]

/**
 * Makes an ensforge client from a wagmi config: reads use wagmi's client of each chain, and writes use the wallet
 * connected when they run.
 *
 * **When to use**
 *
 * Use when the app has a wagmi config (RainbowKit, ConnectKit, Dynamic, Privy, Reown AppKit), instead of passing viem
 * clients to `Ensforge.make`.
 *
 * **Details**
 *
 * - Needs wagmi 3. With wagmi 2, pass its viem clients to `Ensforge.fromViem`.
 * - The ENS chain is `chainId`, else the chain of `deployment`, else mainnet when the config has it, else the first
 *   configured chain ensforge ships a deployment for. Every chain of the config is read through wagmi's client for it; `transports` adds or overrides.
 * - The wallet is looked up on every write, so account and connector changes are followed. With no wallet connected,
 *   writes fail with `WalletError`: `AccountNotFound` when the write needs an account, else `WalletNotConfigured`.
 * - `Ensforge.cacheKey` reads the connected account on each call, so caches keyed by it, such as `@ensforge/react`'s,
 *   follow account switches.
 * - A wallet on another chain is asked to switch through wagmi first. Writes on a chain the config does not have
 *   fail with `ConfigError` (`ChainNotConfigured`) before the wallet is asked.
 *
 * **Gotchas**
 *
 * - Throws `ConfigError` (`UnknownChain`) when no ENS chain can be chosen, or the config has no transport for it.
 * - Throws `ConfigError` (`InvalidDeployment`) as `Ensforge.make` does.
 *
 * **Example** (A client for a wagmi app)
 *
 * ```ts
 * import { Records, Write } from "@ensforge/sdk"
 * import { fromConfig } from "@ensforge/sdk/Wagmi"
 *
 * const ens = fromConfig(wagmiConfig)
 * await Write.send(ens, Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } }))
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export function fromConfig(config: Config, options?: fromConfig.Options): Ensforge.Ensforge {
  return Result.getOrThrow(internal.fromConfig(config, options))
}

/**
 * Types of `Wagmi.fromConfig`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace fromConfig {
  /**
   * Options for `Wagmi.fromConfig`: those of `Ensforge.make`, with the chain and the wallet taken from wagmi.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Omit<Ensforge.Ensforge.Options, "chain" | "wallet"> {
    /**
     * The ENS chain.
     *
     * @default the chain of `deployment`, else mainnet when configured, else the first configured chain with a built-in
     *   deployment
     */
    readonly chainId?: number | undefined
  }

  /**
   * What `Wagmi.fromConfig` throws.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = ConfigError.ConfigError
}
