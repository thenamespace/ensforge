/**
 * Primary names: the name an address chose to be shown as (ENSIP-19 reverse resolution), on Ethereum and on L2s.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as CoinType from "./CoinType.ts"
import type * as Ensforge from "./Ensforge.ts"
import * as reads from "./internal/reverse/get.ts"
import { run } from "./internal/run.ts"

/**
 * Types of `PrimaryName.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * What `PrimaryName.get` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & {
    /** The address to read the primary name of. */
    readonly address: string
    /**
     * The chain of the primary name: a symbol, `{ chainId }` or a coin type of an EVM chain, or `"default"` for the
     * name every EVM chain falls back to.
     *
     * @default "eth"
     */
    readonly coin?: CoinType.Input | "default" | undefined
    /**
     * Require the name to resolve back to the address.
     *
     * @default true
     */
    readonly verify?: boolean | undefined
    /**
     * Fail instead of answering `null`: with `ResolverError` (`PrimaryNameNotSet`) when the address has no primary
     * name, (`PrimaryNameMismatch`) when the name does not resolve back to it, and with `InputError` (`InvalidName`)
     * when the stored name is not normalized.
     */
    readonly strict?: boolean | undefined
  }

  /**
   * Options for `PrimaryName.get`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Reads the primary name of an address (ENSIP-19), checked to resolve back to the address.
 *
 * **Details**
 *
 * - The name counts only when its address record for the chain is the address, so nobody can claim another account's
 *   name. `verify: false` skips this check and returns the stored name.
 * - `coin` selects the chain: Ethereum by default, any EVM chain such as `{ chainId: 8453 }`, or `"default"`. A chain
 *   without a primary name of its own falls back to the default one.
 * - An L2 with ENS's `L2ReverseRegistrar` (Base, OP Mainnet, Arbitrum One, Linea, Scroll and their Sepolia testnets) is
 *   read on the L2 when the client reaches that chain: fresher than Ethereum's proof of it, and independent of its
 *   gateway. Without a transport for the chain, and at a past `blockNumber`, it is read through Ethereum.
 * - It returns `null` when there is no valid primary name. With `strict` it fails instead: with `ResolverError`
 *   (`PrimaryNameNotSet`, `PrimaryNameMismatch`) or `InputError` (`InvalidName`).
 * - Fails with `InputError` (`InvalidAddress`, `InvalidCoinType`) for an invalid address or a coin that is not an EVM
 *   chain, before any request.
 *
 * **Gotchas**
 *
 * - A stored name that is not normalized (`Nick.eth`) or has an encoded label (`[af2c…].eth`) counts as no primary
 *   name. It is never normalized into one.
 * - The `cause` of `PrimaryNameMismatch` is the failure that shows the name does not resolve back, such as the name
 *   that has no resolver.
 *
 * **Example** (Showing a name for an address)
 *
 * ```ts
 * import { Ensforge, PrimaryName } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const name = await PrimaryName.get(ens, { address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" })
 * ```
 *
 * **Example** (Reading the Base primary name)
 *
 * ```ts
 * import { Ensforge, PrimaryName } from "@ensforge/sdk"
 * import { http } from "viem"
 * import { base, mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, transports: { [base.id]: http() } })
 * const name = await PrimaryName.get(ens, {
 *   address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
 *   coin: { chainId: base.id }
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function get(ens: Ensforge.Ensforge, options: get.Options & { readonly strict: true }): Promise<string>
export function get(ens: Ensforge.Ensforge, options: get.Options): Promise<string | null>
export function get(ens: Ensforge.Ensforge, options: get.Options): Promise<string | null> {
  return run(reads.get(ens, options), options)
}
