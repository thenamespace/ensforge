import { Plan } from "@ensforge/sdk"
import type { Write as PromiseWrite } from "@ensforge/sdk"
import { Ensforge, Name } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet, type Sepolia } from "@ensforge/testing/EnsDevnet"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import { http } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

/**
 * A plenty of either payment token, in its smallest unit: a million USDC or a millionth of a million DAI.
 *
 * @internal
 */
export const funds = 10n ** 30n

/**
 * An ensforge client on the Mainnet devnet's L1 that signs as `account` (the test's own funded account by default),
 * holds USDC and DAI, polls every 50 ms and keeps its plans in memory.
 *
 * @internal
 */
export const registrant = Effect.fnUntraced(function*(account?: PrivateKeyAccount) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const signer = account ?? (yield* DevnetTest.TestAccount)
  const { dai, usdc } = l1.ensV2.paymentTokens
  yield* l1.fund({ address: signer.address, tokens: { [usdc]: funds, [dai]: funds } })
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account: signer,
    storage: Plan.memoryStorage(),
    pollingInterval: 50,
    publicRpc: false
  })

  return { l1, layer, signer }
})

/**
 * Runs a send, moving `devnet`'s clock (the Mainnet devnet's by default) past every chain-time wait the send reports,
 * so commitment ages pass without real sleeps.
 *
 * @internal
 */
export const passingWaits = Effect.fnUntraced(function*<
  A,
  E,
  R,
  D extends typeof Mainnet | typeof Sepolia = typeof Mainnet
>(
  send: (onStep: (event: PromiseWrite.Write.Event) => void) => Effect.Effect<A, E, R>,
  devnet: D = Mainnet as D
) {
  const waits = yield* Queue.unbounded<bigint>()
  const mover = yield* Effect.forkChild(
    Effect.forever(
      Effect.flatMap(Queue.take(waits), (seconds) => ChainClock.advance(devnet, { seconds: Number(seconds) }))
    )
  )
  const result = yield* send((event) => {
    if (event.status === "waiting" && event.step.waitFor !== undefined) {
      Queue.offerUnsafe(waits, event.step.waitFor.seconds)
    }
  })
  yield* Fiber.interrupt(mover)

  return result
})

/**
 * A name's expiry, which every name these tests renew or register has.
 *
 * @internal
 */
export const expiryOf = (name: string) =>
  Name.get({ name }).pipe(Effect.flatMap((state) => Effect.fromNullishOr(state.expiry)), Effect.orDie)
