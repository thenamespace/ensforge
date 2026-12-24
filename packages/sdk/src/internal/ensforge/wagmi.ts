import * as Deployments from "@ensforge/contracts/Deployments"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import { type Chain, custom } from "viem"
import { getConnectorClient, getPublicClient, switchChain } from "wagmi/actions"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import { fromViem } from "../errors/fromViem.ts"
import { run } from "../run.ts"
import { withAccountChanges } from "./accountChanges.ts"
import { make } from "./ensforge.ts"

// Named from `wagmi/actions`, not imported from `wagmi`: that entry is wagmi's React layer, whose declarations load
// React and TanStack Query types and fail to type-check against current TanStack Query releases.
type Config = Parameters<typeof getPublicClient>[0]

/**
 * Options of `Wagmi.fromConfig`: those of `Ensforge.make`, with the chain and the wallet taken from wagmi.
 *
 * @internal
 */
export interface FromConfigOptions extends Omit<Ensforge.Ensforge.Options, "chain" | "wallet"> {
  readonly chainId?: number | undefined
}

// The connected wallet, on `target` when it may switch: wagmi switches only to chains of its config, and updates its
// own state when it does. Without a connection there is no wallet, which writes report as `WalletNotConfigured`.
const walletOn = Effect.fnUntraced(function*(config: Config, target: number, autoSwitch: boolean) {
  const context = { chainId: target, operation: "Wagmi.fromConfig" }
  const connected = yield* Effect.tryPromise({
    // wagmi 2 and 3 both reject with `ConnectorNotConnectedError` while no wallet is connected.
    try: () =>
      getConnectorClient(config).catch((error: unknown) =>
        Predicate.hasProperty(error, "name") && error.name === "ConnectorNotConnectedError"
          ? undefined
          : Promise.reject(error)
      ),
    catch: (error) => fromViem(error, context)
  })
  if (connected === undefined || !autoSwitch) return connected

  // wagmi types the chain as one of its config, but has none for a wallet on any other chain.
  const current: Chain | undefined = connected.chain
  if (current?.id === target) return connected
  if (!Arr.some(config.chains, ({ id }) => id === target)) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.ChainNotConfigured({
        chainId: target,
        detail: "add the chain to the wagmi config so the wallet can switch to it and sign there"
      }),
      ...context
    })
  }

  yield* Effect.tryPromise({
    try: () => switchChain(config, { chainId: target }),
    catch: (error) => fromViem(error, context)
  })

  return yield* Effect.tryPromise({
    try: () => getConnectorClient(config, { chainId: target }),
    catch: (error) => fromViem(error, context)
  })
})

/**
 * A client over a wagmi config: reads through wagmi's clients, and writes with the wallet connected when they run.
 *
 * @internal
 */
export const fromConfig = (
  config: Config,
  options: FromConfigOptions = {}
): Result.Result<Ensforge.Ensforge, ConfigError.ConfigError> => {
  const { chainId: _chainId, switchChain: autoSwitch = true, ...makeOptions } = options
  const configured = Arr.map(config.chains, ({ id }) => id)
  // The ENS chain: the one asked for, mainnet when the app has it, or the first one ensforge ships a deployment for.
  const chainId = options.chainId ?? options.deployment?.chainId ??
    (Arr.contains(configured, 1)
      ? 1
      : Option.getOrUndefined(Arr.findFirst(configured, (id) => Deployments.get({ chainId: id }) !== undefined)))
  const chain = Arr.findFirst(config.chains, ({ id }) => id === chainId)
  const publicClient = chainId === undefined ? undefined : getPublicClient(config, { chainId })
  if (chainId === undefined || Option.isNone(chain) || publicClient === undefined) {
    return Result.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.UnknownChain({
          chainId: chainId ?? configured[0] ?? 0,
          detail: "add mainnet, or the ENS chain and its transport, to the wagmi config"
        }),
        operation: "Wagmi.fromConfig"
      })
    )
  }

  // Every chain of the wagmi config is read through wagmi's own client for it, which retries as it is configured to.
  const transports = Rec.fromEntries(Arr.flatMap(configured, (id) => {
    const client = getPublicClient(config, { chainId: id })

    return client === undefined ? [] : [[`${id}`, custom({ request: client.request }, { retryCount: 0 })] as const]
  }))

  // The connected account, read on each call, so `Ensforge.cacheKey` follows wagmi's account switches.
  const currentAccount = () => {
    const { connections, current } = config.state

    return current === null ? undefined : connections.get(current)?.accounts[0]
  }
  const client = make({
    pollingInterval: publicClient.pollingInterval,
    ...makeOptions,
    chain: chain.value,
    transports: { ...transports, ...makeOptions.transports },
    // `run` is the sdk's run boundary: the client takes a wallet getter as a Promise function.
    wallet: (target) => run(walletOn(config, target, autoSwitch)),
    switchChain: autoSwitch
  }, { currentAccount })

  return Result.map(
    client,
    (ens) => withAccountChanges(ens, (listener) => config.subscribe(currentAccount, () => listener()))
  )
}
