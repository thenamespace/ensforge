import * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type * as RequestResolver from "effect/RequestResolver"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import {
  type Account,
  type Address,
  type BlockTag,
  type Chain,
  createClient,
  custom,
  keccak256,
  stringToHex
} from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { type ContractRead, makeResolver } from "../rpc/batch.ts"
import { routes } from "./chains.ts"
import * as config from "./config.ts"
import { addressOf, asClient, type WalletClient, walletOn } from "./wallet.ts"

// The public interface declares the same key (`Ensforge.ts`).
const TypeId = "~@ensforge/sdk/Ensforge" as const

/**
 * What a client keeps besides its public fields.
 *
 * @internal
 */
export interface State {
  /** The read client of a chain, built on first use; `undefined` when ensforge cannot reach the chain. */
  readonly clientOf: (chainId: number) => Ensforge.ViemClient | undefined
  /** The wallet that signs on a chain, on whatever chain it is; `undefined` without one. */
  readonly walletOn: (chainId: number) => Effect.Effect<WalletClient | undefined, EnsforgeError.EnsforgeError>
  /** The definition of a chain ensforge knows: the client's own, or an L2 it has a public RPC for. */
  readonly chainOf: (chainId: number) => Chain | undefined
  /** Whether writes ask the wallet to switch chains (`switchChain`). */
  readonly switchChain: boolean
  /** The configured signer: a local account, an address, or `undefined` for the wallet's own. */
  readonly signer: Account | Address | undefined
  /**
   * The signer's address now: the configured signer's, else the wallet's account. A wallet getter is only known once
   * a write asked it, so this is the account of the wallet it returned last.
   */
  readonly currentAccount: () => Address | undefined
  /** The multicall batcher of a chain, built with its read client; `undefined` with batching off. */
  readonly batcherOf: (chainId: number) => RequestResolver.RequestResolver<ContractRead> | undefined
  /** What sets the client's answers apart in `cacheKey` besides its account: `""` for the defaults. */
  readonly variant: string
  /** Values reads remember for a while, such as where names live, keyed by what they answer. */
  readonly memo: Map<string, { readonly expiresAt: number; readonly value: unknown }>
}

// Kept beside the value, not on it, so inspection and spreading never show clients or accounts.
const states = new WeakMap<Ensforge.Ensforge, State>()

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: TypeId,
  toJSON(this: Ensforge.Ensforge) {
    return {
      _id: "Ensforge",
      chain: this.chain,
      deployment: this.deployment.name,
      account: this.account
    }
  }
}

/** @internal */
export const isEnsforge = (u: unknown): u is Ensforge.Ensforge => Predicate.hasProperty(u, TypeId)

/**
 * The state of a client. Every `Ensforge` value comes from `make`, which registers it.
 *
 * @internal
 */
export const stateOf = (ens: Ensforge.Ensforge): State => {
  const state = states.get(ens)
  if (state === undefined) throw new Error("ensforge: the client was not made by Ensforge.make")

  return state
}

const configError = (reason: ConfigError.Reason, chainId: number) =>
  Result.fail(new ConfigError.ConfigError({ reason, operation: "Ensforge.make", chainId }))

// A deployment other than the chain's built-in one, by its name and a hash of its addresses, and a block tag other than
// `latest`. RPC URLs are left out: they carry API keys, and the nodes of one chain answer alike.
const variantOf = (deployment: Deployments.Profile, blockTag: BlockTag): string => {
  const profile = deployment === Deployments.get({ chainId: deployment.chainId })
    ? ""
    : `:${deployment.name}@${Str.slice(0, 10)(keccak256(stringToHex(JSON.stringify(deployment))))}`

  return blockTag === "latest" ? profile : `${profile}:${blockTag}`
}

/**
 * Makes a client. An adapter's `currentAccount` is the signer's account whenever none is configured, read on each use
 * (`ens.account`, `cacheKey`), for wallets that know their account before a write asks them, such as a wagmi
 * connection.
 *
 * @internal
 */
export const make = (
  options: Ensforge.Ensforge.Options,
  adapter?: { readonly currentAccount?: (() => Address | undefined) | undefined } | undefined
): Result.Result<Ensforge.Ensforge, ConfigError.ConfigError> => {
  const chainId = options.chain.id
  const deployment = options.deployment ?? Deployments.get({ chainId })
  if (deployment === undefined) return configError(new ConfigError.UnknownChain({ chainId }), chainId)

  const issues = Deployments.issues(deployment)
  if (issues.length > 0) return configError(new ConfigError.InvalidDeployment({ issues }), chainId)
  if (deployment.chainId !== chainId) {
    return configError(
      new ConfigError.InvalidDeployment({
        issues: [`the deployment is for chain ${deployment.chainId}, not ${chainId}`]
      }),
      chainId
    )
  }

  const reach = routes(options)
  const clients = new Map<number, Ensforge.ViemClient>()
  const clientOf = (id: number) => {
    const existing = clients.get(id)
    if (existing !== undefined) return existing

    const transport = reach.transportOf(id)
    if (transport === undefined) return undefined

    const client = createClient({
      chain: reach.chainOf(id),
      transport,
      // viem follows CCIP-Read unless the client turns it off; reads that must not reach a gateway turn it off per call.
      ...(options.ccipRead === false ? { ccipRead: false } : {}),
      ...(options.pollingInterval === undefined ? {} : { pollingInterval: options.pollingInterval }),
      ...(options.cacheTime === undefined ? {} : { cacheTime: options.cacheTime })
    })
    clients.set(id, client)

    return client
  }
  const batchers = new Map<number, RequestResolver.RequestResolver<ContractRead>>()
  const resolved = config.resolve(options)
  const batcherOf = (id: number) => {
    const { multicall } = resolved.batch
    const client = clientOf(id)
    if (multicall === false || client === undefined) return undefined

    const batcher = batchers.get(id) ?? makeResolver(client, multicall)
    batchers.set(id, batcher)

    return batcher
  }
  if (reach.transportOf(chainId) === undefined) {
    return configError(new ConfigError.ChainNotConfigured({ chainId }), chainId)
  }

  const walletAccount = typeof options.wallet === "object" ? asClient(options.wallet).account : undefined
  const signer = options.account ?? walletAccount
  const wallets = walletOn(options, reach)
  let lastWallet: WalletClient | undefined
  const self = Object.create(Proto)
  self.chain = Object.freeze({ id: chainId, name: options.chain.name })
  self.deployment = deployment
  const adapterAccount = adapter?.currentAccount
  if (adapterAccount === undefined || signer !== undefined) self.account = addressOf(signer)
  // An adapter's wallet knows its account at any time: plans and reads that default to `ens.account` follow it.
  else Object.defineProperty(self, "account", { get: adapterAccount, enumerable: true })
  self.config = resolved
  states.set(self, {
    clientOf,
    walletOn: (id) => Effect.tap(wallets(id), (wallet) => Effect.sync(() => (lastWallet = wallet))),
    chainOf: reach.chainOf,
    switchChain: options.switchChain !== false,
    signer,
    currentAccount: () =>
      addressOf(options.account) ?? adapterAccount?.() ?? addressOf(lastWallet?.account ?? walletAccount),
    batcherOf,
    variant: variantOf(deployment, resolved.blockTag),
    memo: new Map()
  })

  return Result.succeed(self)
}

/**
 * A copy of a client that reads chain `chainId` through `client`, with its own multicall batcher and memo, so no
 * answer read through one is served to the other. Everything else, its signer and config included, is shared.
 *
 * @internal
 */
export const withReadClient = (
  ens: Ensforge.Ensforge,
  chainId: number,
  client: Ensforge.ViemClient
): Ensforge.Ensforge => {
  const state = stateOf(ens)
  const { multicall } = ens.config.batch
  const batcher = multicall === false ? undefined : makeResolver(client, multicall)
  const self = Object.create(Proto)
  Object.defineProperties(self, Object.getOwnPropertyDescriptors(ens))
  states.set(self, {
    ...state,
    clientOf: (id) => id === chainId ? client : state.clientOf(id),
    batcherOf: (id) => id === chainId ? batcher : state.batcherOf(id),
    memo: new Map()
  })

  return self
}

/** @internal */
export const fromViem = (
  client: Ensforge.ViemClientLike,
  options?: Ensforge.fromViem.Options
): Result.Result<Ensforge.Ensforge, ConfigError.ConfigError> => {
  const { chain } = client
  if (chain === undefined) {
    return Result.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.InvalidOption({
          option: "client.chain",
          detail: "make the viem client with a `chain`"
        }),
        operation: "Ensforge.fromViem"
      })
    )
  }

  // The client reads its own chain, retrying as it is configured to, and signs when it has an account.
  return make({
    ...options,
    chain,
    transports: { ...options?.transports, [chain.id]: custom({ request: client.request }, { retryCount: 0 }) },
    ccipRead: options?.ccipRead ?? (client.ccipRead === false ? false : undefined),
    pollingInterval: options?.pollingInterval ?? client.pollingInterval,
    ...(client.account === undefined ? {} : { wallet: client })
  })
}

/** @internal */
export const clientOf = (
  ens: Ensforge.Ensforge,
  chainId: number
): Result.Result<Ensforge.ViemClient, ConfigError.ConfigError> => {
  const client = stateOf(ens).clientOf(chainId)

  return client === undefined
    ? Result.fail(
      new ConfigError.ConfigError({ reason: new ConfigError.ChainNotConfigured({ chainId }), chainId })
    )
    : Result.succeed(client)
}

/**
 * A key that changes when the client's chain, signer, indexer, deployment or block tag does:
 * `<chainId>:<account>:<indexer>`, the account lowercase and empty without one, then the client's `variant`.
 *
 * @internal
 */
export const cacheKey = (ens: Ensforge.Ensforge): string => {
  const { currentAccount, variant } = stateOf(ens)
  const account = Str.toLowerCase(currentAccount() ?? "")

  return `${ens.chain.id}:${account}:${ens.config.indexer?.key ?? ""}${variant}`
}
