/**
 * The ensforge client: the ENS chain and deployment, how each chain is reached, and the wallet that signs. Every
 * action takes one.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Deployments } from "@ensforge/contracts"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import * as Result from "effect/Result"
import type { Account, Address, BlockTag, Chain, Client as ViemBaseClient, EIP1193RequestFn, Transport } from "viem"

import type * as ConfigError from "./ConfigError.ts"
import type * as Indexer from "./Indexer.ts"
import * as internal from "./internal/ensforge/ensforge.ts"
import { version as packageVersion } from "./internal/version.ts"
import type * as Plan from "./Plan.ts"

const TypeId = "~@ensforge/sdk/Ensforge" as const

/**
 * The ensforge client.
 *
 * **Details**
 *
 * An immutable value. Its per-chain viem clients are built on first use and shared by every action called with it,
 * so concurrent reads on one chain share a multicall.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Ensforge extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: typeof TypeId
  /** The chain ENS lives on, which selects the deployment. */
  readonly chain: { readonly id: number; readonly name: string }
  /** The ENS contracts on that chain. */
  readonly deployment: Deployments.Profile
  /** The default signer's address, or `undefined` without an account, or when the wallet is a getter. */
  readonly account: Address | undefined
  /** The settings the client was made with, defaults filled in. */
  readonly config: Ensforge.Config
}

/**
 * Types of `Ensforge.Ensforge`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Ensforge {
  /**
   * Options for `Ensforge.make`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The chain ENS lives on (`mainnet` or `sepolia` from `viem/chains`); it selects the deployment. */
    readonly chain: Chain
    /**
     * The ENS contracts. Required for chains ensforge does not ship, such as devnets and forks.
     *
     * @default `Deployments.get({ chainId: chain.id })`
     */
    readonly deployment?: Deployments.Profile | undefined
    /**
     * RPC transports by chain id, the ENS chain included: `{ [mainnet.id]: http(url) }`. Reuse a viem client with
     * `custom(client)`.
     *
     * @default each chain's public RPC (see `publicRpc`)
     */
    readonly transports?: Readonly<Record<number, Transport>> | undefined
    /**
     * Use a chain's public RPC when `transports` has none for it: `chain`'s own for the ENS chain, and a built-in one
     * for the chains L2 names live on. Public RPCs are rate limited: pass `transports` in production.
     *
     * @default true
     */
    readonly publicRpc?: boolean | undefined
    /**
     * The wallet that signs on every chain, or a getter for a wallet that connects later. A getter receives the chain
     * the write is sent on.
     *
     * @default none: writes need a local `account`
     */
    readonly wallet?:
      | ViemClientLike
      | ((chainId: number) => ViemClientLike | undefined | Promise<ViemClientLike | undefined>)
      | undefined
    /**
     * The signer. A local account (`privateKeyToAccount(key)`) signs on any chain itself, through that chain's
     * transport. An address selects one of the wallet's accounts.
     *
     * @default the wallet's account
     */
    readonly account?: Account | Address | undefined
    /**
     * Ask `wallet` to switch chains before a write on another chain. With `false`, a wallet on another chain fails
     * the write with `WalletError` (`ChainMismatch`).
     *
     * @default true
     */
    readonly switchChain?: boolean | undefined
    /**
     * Polling interval of the viem clients ensforge builds, in milliseconds.
     *
     * @default viem's (4 seconds)
     */
    readonly pollingInterval?: number | undefined
    /**
     * How long the viem clients ensforge builds cache block numbers, in milliseconds.
     *
     * @default `pollingInterval`
     */
    readonly cacheTime?: number | undefined
    /**
     * Off-chain resolution (CCIP-Read). `false` disables it. `gatewayUrls` replace the Universal Resolver's batch
     * gateways, not the gateways of individual resolvers.
     *
     * @default the Universal Resolver's own batch gateway
     */
    readonly ccipRead?: { readonly gatewayUrls?: ReadonlyArray<string> | undefined } | false | undefined
    /**
     * Coalesce concurrent contract reads into multicall. `batchSize` is in calldata bytes, `wait` in milliseconds.
     *
     * @default { multicall: true }
     */
    readonly batch?: {
      readonly multicall?:
        | boolean
        | { readonly batchSize?: number | undefined; readonly wait?: number | undefined }
        | undefined
    } | undefined
    /**
     * The block tag reads use by default.
     *
     * @default "latest"
     */
    readonly blockTag?: BlockTag | undefined
    /**
     * Simulate writes before the wallet prompt.
     *
     * @default true
     */
    readonly simulate?: boolean | undefined
    /**
     * Where sent plans keep their progress.
     *
     * @default Plan.memoryStorage()
     */
    readonly storage?: Plan.Storage | undefined
    /**
     * Storage gateways for avatars and content-hash URLs.
     *
     * @default https://ipfs.io, https://arweave.net and https://api.gateway.ethswarm.org
     */
    readonly gateways?: Gateways | undefined
    /**
     * The indexer `Indexer` reads go through, such as `IndexerBigname.make()`.
     *
     * @default none: `Indexer` reads fail with `ConfigError` (`IndexerNotConfigured`)
     */
    readonly indexer?: Indexer.Indexer | undefined
  }

  /**
   * The settings a client was made with, defaults filled in.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Config {
    readonly ccipRead: { readonly gatewayUrls: ReadonlyArray<string> } | false
    readonly batch: { readonly multicall: false | { readonly batchSize: number; readonly wait: number } }
    readonly blockTag: BlockTag
    readonly simulate: boolean
    readonly storage: Plan.Storage
    /** Gateway origins, without a trailing slash. */
    readonly gateways: { readonly [Protocol in keyof Gateways]-?: string }
    /** The indexer `Indexer` reads go through. */
    readonly indexer: Indexer.Indexer | undefined
  }

  /**
   * HTTP gateways that turn decentralized-storage URIs (avatars, content hashes) into URLs a browser loads. Each is an
   * origin, such as `https://ipfs.io`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Gateways {
    /** For `ipfs://`, `ipns://` and bare CIDs. */
    readonly ipfs?: string | undefined
    /** For `ar://`. */
    readonly arweave?: string | undefined
    /** For `bzz://` content hashes. */
    readonly swarm?: string | undefined
  }

  /**
   * The block a read runs at: a number, or a tag. Without either, the client's `blockTag`.
   *
   * **Gotchas**
   *
   * - A block applies to the client's ENS chain. A name that lives on an L2 is read there at its latest block, except
   *   at a block number, which keeps the read on the ENS chain.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type BlockOptions =
    | { readonly blockNumber?: bigint | undefined; readonly blockTag?: undefined }
    | { readonly blockNumber?: undefined; readonly blockTag?: BlockTag | undefined }

  /**
   * The options every read that may follow CCIP-Read takes: the block, and the gateways for this call.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ReadOptions = BlockOptions & {
    /** The CCIP-Read batch gateways for this call, instead of the client's `ccipRead.gatewayUrls`. */
    readonly gatewayUrls?: ReadonlyArray<string> | undefined
  }
}

/**
 * A viem client ensforge reads with. viem's base client type keeps type checking fast; any `PublicClient` or
 * `WalletClient` fits.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ViemClient = ViemBaseClient<Transport, Chain | undefined>

/**
 * A viem client as ensforge's options take it: any `PublicClient`, `WalletClient` or `createClient` client.
 *
 * **Details**
 *
 * It leaves out viem's generic `extend` and typed `request`, so app code that creates a client inline does not make
 * the type checker infer viem's generics against them (about 120k type instantiations).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ViemClientLike =
  & Pick<
    ViemBaseClient<Transport, Chain | undefined, Account | undefined>,
    | "account"
    | "batch"
    | "cacheTime"
    | "ccipRead"
    | "chain"
    | "key"
    | "name"
    | "pollingInterval"
    | "transport"
    | "type"
    | "uid"
  >
  & { readonly request: EIP1193RequestFn }

/**
 * Checks whether a value is an ensforge client.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isEnsforge: (u: unknown) => u is Ensforge = internal.isEnsforge

/**
 * Makes an ensforge client.
 *
 * **Details**
 *
 * - `chain` selects the ENS deployment (mainnet, Sepolia); other chains need `deployment`.
 * - Each chain is read through `transports`, or its public RPC when `transports` has none for it (`publicRpc`), so
 *   names that live on an L2 work without setup.
 * - `wallet` signs on every chain, switching chains before a write. A local `account` signs on any chain itself.
 *
 * **Gotchas**
 *
 * - Throws `ConfigError` (`UnknownChain`) when the chain has no built-in deployment and none is given.
 * - Throws `ConfigError` (`InvalidDeployment`) when `deployment` is invalid or for another chain.
 * - Throws `ConfigError` (`ChainNotConfigured`) when the ENS chain has no transport and `publicRpc` is `false`.
 *
 * **Example** (Reading with public RPCs)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 *
 * ens.deployment.name // => "mainnet"
 * ens.config.blockTag // => "latest"
 * ```
 *
 * **Example** (A devnet)
 *
 * ```ts
 * import { Deployments } from "@ensforge/contracts"
 * import { Ensforge } from "@ensforge/sdk"
 * import { http } from "viem"
 * import { foundry } from "viem/chains"
 *
 * const ens = Ensforge.make({
 *   chain: foundry,
 *   transports: { [foundry.id]: http("http://127.0.0.1:8545") },
 *   deployment: devnetProfile
 * })
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export function make(options: Ensforge.Options): Ensforge {
  return Result.getOrThrow(internal.make(options))
}

/**
 * Types of `Ensforge.make`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace make {
  /**
   * What `Ensforge.make` throws.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = ConfigError.ConfigError
}

/**
 * Makes an ensforge client that reads, and signs when it has an account, through an existing viem client.
 *
 * **Details**
 *
 * The client's chain selects the deployment. Other chains are reached as `Ensforge.make` reaches them. A client with
 * `ccipRead: false` keeps off-chain resolution off, unless `ccipRead` is set here.
 *
 * **Gotchas**
 *
 * - Throws `ConfigError` (`InvalidOption`) when the client has no `chain`.
 * - Throws `ConfigError` (`UnknownChain`, `InvalidDeployment`) as `Ensforge.make` does.
 *
 * **Example** (From a viem client)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 * import { createPublicClient, http } from "viem"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.fromViem(createPublicClient({ chain: mainnet, transport: http() }))
 *
 * ens.chain.id // => 1
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export function fromViem(client: ViemClientLike, options?: fromViem.Options): Ensforge {
  return Result.getOrThrow(internal.fromViem(client, options))
}

/**
 * Types of `Ensforge.fromViem`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace fromViem {
  /**
   * Options for `Ensforge.fromViem`: those of `Ensforge.make`, but the chain and wallet come from the client.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Omit<Ensforge.Options, "chain" | "wallet"> {}

  /**
   * What `Ensforge.fromViem` throws.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = ConfigError.ConfigError
}

/**
 * The viem client ensforge reads a chain with, the ENS chain's by default: an escape hatch for calls ensforge does
 * not make.
 *
 * **Gotchas**
 *
 * - Throws `ConfigError` (`ChainNotConfigured`) when ensforge cannot reach the chain: no transport, and no public RPC.
 *
 * **Example** (Reading the block number)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const client = Ensforge.viemClient(Ensforge.make({ chain: mainnet }))
 *
 * client.chain?.id // => 1
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export function viemClient(ens: Ensforge, options?: viemClient.Options): ViemClient {
  return Result.getOrThrow(internal.clientOf(ens, options?.chainId ?? ens.chain.id))
}

/**
 * Types of `Ensforge.viemClient`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace viemClient {
  /**
   * Options for `Ensforge.viemClient`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The chain to read; the ENS chain when unset. */
    readonly chainId?: number | undefined
  }

  /**
   * What `Ensforge.viemClient` throws.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = ConfigError.ConfigError
}

/**
 * A key that changes when what a read's answer depends on changes: the ENS chain and its deployment, the signer's
 * account, the indexer and the block tag.
 *
 * **When to use**
 *
 * Use to cache read results per client, as `@ensforge/react` does, so a cache survives a new client object for the
 * same chain and account and never mixes two accounts' answers.
 *
 * **Details**
 *
 * - The key is `<chainId>:<account>:<indexer>`: the account lowercase, and the indexer's `key`. Each is empty when the
 *   client has none. A deployment other than the chain's built-in one adds `:<name>@<hash of its addresses>`, and a
 *   `blockTag` other than `latest` adds `:<blockTag>`.
 * - It reads the account on each call. With a wallet getter, the account is the one of the wallet the getter returned
 *   last, so it follows a wallet that switches accounts from the next write on.
 *
 * **Gotchas**
 *
 * - `transports`, `ccipRead` and `gateways` are not part of the key: clients of one chain id that reach different chains,
 *   such as mainnet and a local fork of it, share a key unless their deployments differ. Keep their caches apart.
 * - An indexer's `key` holds its whole `url`. Pass API keys in `headers`, not in the URL.
 *
 * **Example** (A key per account)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const account = "0x225f137127d9067788314bc7fcc1f36746a3c3B5"
 *
 * Ensforge.cacheKey(Ensforge.make({ chain: mainnet })) // => "1::"
 * Ensforge.cacheKey(Ensforge.make({ chain: mainnet, account })) // => "1:0x225f137127d9067788314bc7fcc1f36746a3c3b5:"
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const cacheKey: (ens: Ensforge) => string = internal.cacheKey

/**
 * The version of `@ensforge/sdk` that is running.
 *
 * **Example** (Reading the version)
 *
 * ```ts import.meta.vitest
 * import { Ensforge } from "@ensforge/sdk"
 *
 * typeof Ensforge.version // => "string"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const version: string = packageVersion
