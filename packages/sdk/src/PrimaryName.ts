/**
 * Primary names: the name an address chose to be shown as (ENSIP-19 reverse resolution), on Ethereum and on L2s.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Account, Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ChainError from "./ChainError.ts"
import type * as CoinType from "./CoinType.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as GatewayError from "./GatewayError.ts"
import type * as InputError from "./InputError.ts"
import * as claims from "./internal/reverse/claim.ts"
import * as reads from "./internal/reverse/get.ts"
import * as writes from "./internal/reverse/set.ts"
import { run } from "./internal/run.ts"
import type * as NameError from "./NameError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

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

/**
 * Types of `PrimaryName.getMany`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getMany {
  /**
   * What `PrimaryName.getMany` reads: `PrimaryName.get`'s parameters for a list of addresses, without `strict`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.ReadOptions & Pick<get.Parameters, "coin" | "verify"> & {
    /** The addresses to read the primary names of. */
    readonly addresses: ReadonlyArray<string>
  }

  /**
   * Options for `PrimaryName.getMany`.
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
 * Reads the primary names of many addresses at once (ENSIP-19), each checked to resolve back to its address.
 *
 * **Details**
 *
 * - The answer is aligned with `addresses`: one entry per address, in order, duplicates included. An address without a
 *   valid primary name has `null`, as `PrimaryName.get` answers.
 * - The reads run concurrently, so their contract reads join the client's multicall batch.
 * - `coin`, `verify` and the block options apply to every address.
 * - Fails with `InputError` (`InvalidAddress`, `InvalidCoinType`) when any input is invalid, before any request. Other
 *   failures, such as an RPC error, fail the whole read.
 *
 * **Example** (Showing names for a list of addresses)
 *
 * ```ts
 * import { Ensforge, PrimaryName } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const names = await PrimaryName.getMany(ens, {
 *   addresses: ["0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045", "0x225f137127d9067788314bc7fcc1f36746a3c3B5"]
 * })
 * ```
 *
 * @see `PrimaryName.get`
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export function getMany(ens: Ensforge.Ensforge, options: getMany.Options): Promise<ReadonlyArray<string | null>> {
  return run(reads.getMany(ens, options), options)
}

/**
 * Types of `PrimaryName.set`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace set {
  /**
   * Options for `PrimaryName.set`: a name to set for an address, or a signed claim to relay.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = NameOptions | ClaimOptions

  /**
   * Sets or clears the primary name of the signer, or of an address it may name.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface NameOptions {
    /** The primary name, normalized and without encoded labels, or `null` to clear it. */
    readonly name: string | null
    /**
     * Whose primary name: the signer's, or an address it may name. On Ethereum that is an address whose registry
     * operator the signer is, or a contract it owns (Ownable) or names (ENSv2 ContractNamer); on an L2, a contract it
     * owns (Ownable).
     *
     * @default the signer
     */
    readonly address?: string | undefined
    /**
     * The chain of the primary name: a symbol, `{ chainId }` or a coin type of an EVM chain; `"default"` for the name
     * every EVM chain falls back to; `"all"` to set the default name and clear Ethereum's own.
     *
     * @default "eth"
     */
    readonly coin?: CoinType.Input | "default" | "all" | undefined
    /**
     * Fail with `PrimaryNameMismatch` unless the name resolves back to the address.
     *
     * @default true
     */
    readonly verify?: boolean | undefined
    /** Write the name's missing address (Ethereum's, or the default EVM address) first, in the same plan. */
    readonly ensureForward?: boolean | undefined
    readonly claim?: undefined
    readonly signature?: undefined
  }

  /**
   * Relays a claim from `PrimaryName.signClaim` on one of its chains. Any account can send it.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface ClaimOptions {
    readonly claim: signClaim.Claim
    readonly signature: Hex
    /**
     * The chain to relay the claim on, one of the claim's.
     *
     * @default the claim's chain, when it has one
     */
    readonly coin?: CoinType.Input | undefined
    /**
     * Fail with `PrimaryNameMismatch` unless the claim's name resolves back to its address on the chain.
     *
     * @default true
     */
    readonly verify?: boolean | undefined
    readonly name?: undefined
    readonly address?: undefined
    readonly ensureForward?: undefined
  }

  /**
   * The failures of `PrimaryName.set`'s plan and its known reverts.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | ResolverError.ResolverError
    | AuthorizationError.AuthorizationError
    | ConfigError.ConfigError
    | WalletError.WalletError
}

/**
 * Sets or clears a primary name (ENSIP-19): on Ethereum, as the default for every EVM chain, or on an L2. Or relays a
 * claim signed with `PrimaryName.signClaim`.
 *
 * **Details**
 *
 * - Making the write sends nothing: send it with `Write.send`, alone or with other writes.
 * - `coin` selects the record: Ethereum's (`addr.reverse`) by default, `"default"` for every EVM chain
 *   (`default.reverse`), `"all"` to set the default and clear Ethereum's, or an L2 such as `{ chainId: 8453 }`.
 * - Clearing Ethereum's name (`name: null`) removes its reverse record's resolver, so the default name applies again.
 *   Setting the default name also clears an Ethereum name that differs from it, which would hide it on Ethereum.
 * - An L2's name is set on the L2, by the signer: the wallet is asked to switch chains. The client needs a transport
 *   for the chain.
 * - Before planning, it checks that the name resolves back to the address (`verify`), and fails with `ResolverError`
 *   (`PrimaryNameMismatch`) otherwise. `ensureForward` writes the missing address instead, through the name's
 *   resolver, on Ethereum, with or without `verify`.
 * - A default name with only an Ethereum address works on Ethereum alone: the plan warns with
 *   `DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY`.
 * - Through a route (`via`) that sends as another account, the signer's Ethereum name is still sent by the signer, with
 *   the warning `PRIMARY_NAME_ROUTED_TO_SIGNER`: reverse registrars name the account that calls them.
 * - Fails with `InputError` (`InvalidName`) for a name that is not normalized or has an encoded label, (`InvalidAddress`,
 *   `InvalidCoinType`) for other bad input, `AuthorizationError` (`NotApproved`) when the signer may not name
 *   `address`, and `ConfigError` (`UnsupportedOnDeployment`) for a chain without an L2 reverse registrar or
 *   (`ChainNotConfigured`) for one the client does not reach.
 * - A relayed claim fails with `AuthorizationError` (`SignatureInvalid`, `SignatureExpired`) when the registrar refuses
 *   it, and with `InputError` (`InvalidCoinType`) before sending when it does not cover the chain.
 *
 * **Example** (Setting the signer's primary name)
 *
 * ```ts import.meta.vitest
 * import { PrimaryName, Write } from "@ensforge/sdk"
 *
 * const write = PrimaryName.set({ name: "nick.eth" })
 *
 * write.operation // => "PrimaryName.set"
 * Write.isWrite(write) // => true
 * ```
 *
 * **Example** (Sending it, with the name's address written first when missing)
 *
 * ```ts
 * import { Ensforge, PrimaryName, Write } from "@ensforge/sdk"
 * import { custom } from "viem"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: { transport: custom(window.ethereum) } })
 * await Write.send(ens, PrimaryName.set({ name: "nick.eth", ensureForward: true }))
 * ```
 *
 * **Example** (Setting the Base primary name, on Base)
 *
 * ```ts
 * import { Ensforge, PrimaryName, Write } from "@ensforge/sdk"
 * import { http } from "viem"
 * import { base, mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, transports: { [base.id]: http() }, account })
 * await Write.send(ens, PrimaryName.set({ name: "nick.eth", coin: { chainId: base.id } }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set: (options: set.Options) => Write.Write<void, set.ErrorType> = writes.set

/**
 * Types of `PrimaryName.signClaim`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace signClaim {
  /**
   * What `PrimaryName.signClaim` signs.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    /** The primary name, normalized and without encoded labels, or `null` to clear it. */
    readonly name: string | null
    /** The L2s the claim sets the primary name on, by chain ID, in ascending order. */
    readonly chainIds: ReadonlyArray<number>
    /**
     * Whose primary name: the signer's, or a contract it owns (Ownable).
     *
     * @default the signer
     */
    readonly address?: string | undefined
    /**
     * Seconds until the claim expires: at most one hour, the reverse registrars' limit.
     *
     * @default 3600n
     */
    readonly expiresIn?: bigint | undefined
    /**
     * Fail with `PrimaryNameMismatch` unless the name resolves back to the address on each chain.
     *
     * @default true
     */
    readonly verify?: boolean | undefined
    /** The signer, when not the client's. */
    readonly account?: Account | Address | undefined
  }

  /**
   * Options for `PrimaryName.signClaim`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Parameters {
    /** Aborts the call: it rejects with `signal.reason` and stops its requests. */
    readonly signal?: AbortSignal | undefined
  }

  /**
   * What a claim's signature covers. Plain JSON, so it can be sent to a relaying server as is.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Claim {
    /** The L2 reverse registrar the claim is for; its address is part of the signed message. */
    readonly registrar: Address
    /** The address being named. */
    readonly address: Address
    /** The Ownable owner who signed for the contract at `address`; absent when the address signed itself. */
    readonly owner?: Address | undefined
    /** The primary name; empty to clear it. */
    readonly name: string
    /** The L2s the claim covers, by chain ID. */
    readonly chainIds: ReadonlyArray<number>
    /** Unix time in seconds after which the registrars refuse the claim. */
    readonly expiry: number
  }

  /**
   * A signed claim, for `PrimaryName.set` on each of its chains.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface ReturnType {
    readonly claim: Claim
    readonly signature: Hex
  }

  /**
   * The failures of `PrimaryName.signClaim`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | ResolverError.ResolverError
    | WalletError.WalletError
    | ConfigError.ConfigError
    | ChainError.ChainError
    | GatewayError.GatewayError
}

/**
 * Signs a claim to a primary name on one or more L2s, with one signature and no transaction. Anyone can then relay it
 * on each chain with `PrimaryName.set({ claim, signature })`, so the account needs no gas there.
 *
 * **Details**
 *
 * - The claim is for ENS's `L2ReverseRegistrar`: every mainnet L2 shares one, so one signature covers all of
 *   `chainIds`; testnets share another.
 * - It expires `expiresIn` seconds (at most one hour) after the latest block of the earliest of those chains: read on
 *   the chains the client reaches, and on the ENS chain for the others.
 * - The account signs the registrar's message (EIP-191), without switching chains. A smart account signs as itself:
 *   with ERC-1271 where it is deployed, or with an ERC-6492 signature where it is not yet.
 * - `address` names a contract the signer owns (Ownable): the claim names the signer as `owner`, and each registrar
 *   checks the ownership.
 * - Before signing, it checks that the name resolves back to the address on each chain (`verify`).
 * - Fails with `InputError` (`InvalidCoinType`) when `chainIds` is empty, not ascending, includes the ENS chain or
 *   mixes mainnet L2s and testnets, (`InvalidDuration`) when `expiresIn` is not 1 to 3600 seconds, (`InvalidName`,
 *   `InvalidAddress`) for bad input, and `ConfigError` (`UnsupportedOnDeployment`) for a chain without an L2 reverse
 *   registrar.
 *
 * **Example** (One signature for two L2s, relayed on each)
 *
 * ```ts
 * import { Ensforge, PrimaryName, Write } from "@ensforge/sdk"
 * import { http } from "viem"
 * import { base, mainnet, optimism } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, account })
 * const signed = await PrimaryName.signClaim(ens, { name: "nick.eth", chainIds: [optimism.id, base.id] })
 *
 * // On a server whose client reaches both chains and pays for the transactions:
 * const relayer = Ensforge.make({
 *   chain: mainnet,
 *   transports: { [optimism.id]: http(), [base.id]: http() },
 *   account: relayerAccount
 * })
 * await Write.send(relayer, PrimaryName.set({ ...signed, coin: { chainId: optimism.id } }))
 * await Write.send(relayer, PrimaryName.set({ ...signed, coin: { chainId: base.id } }))
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export function signClaim(ens: Ensforge.Ensforge, options: signClaim.Options): Promise<signClaim.ReturnType> {
  return run(claims.signClaim(ens, options), options)
}
