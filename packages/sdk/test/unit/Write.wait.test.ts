import { assert, describe, it } from "@effect/vitest"
import { Ensforge } from "@ensforge/sdk"
import { waitFor } from "@ensforge/sdk/internal/write/wait"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as TestClock from "effect/testing/TestClock"
import { custom, numberToHex } from "viem"
import { mainnet } from "viem/chains"

// A chain whose block 5 was mined at 1000 and whose latest block is at `latest.timestamp`, which the test moves.
const chainAt = (latest: { timestamp: number }) => {
  const block = (number: number, timestamp: number) => ({
    number: numberToHex(number),
    hash: `0x${"11".repeat(32)}`,
    timestamp: numberToHex(timestamp),
    transactions: []
  })
  const ens = Ensforge.make({
    chain: mainnet,
    pollingInterval: 1_000,
    transports: {
      [mainnet.id]: custom({
        request: async ({ method, params }: { readonly method: string; readonly params?: ReadonlyArray<unknown> }) => {
          if (method !== "eth_getBlockByNumber") throw new Error(`unexpected ${method}`)

          return params?.[0] === "latest" ? block(9, latest.timestamp) : block(5, 1_000)
        }
      }, { retryCount: 0 })
    },
    publicRpc: false
  })

  return Ensforge.viemClient(ens, { chainId: mainnet.id })
}

describe("Write chain-time waits", () => {
  it.effect("wait from the block that confirmed the previous step until chain time passes", () =>
    Effect.gen(function*() {
      const latest = { timestamp: 1_030 }
      const client = chainAt(latest)

      const fiber = yield* Effect.forkChild(waitFor(client, { seconds: 60n }, 5n, {}))
      yield* TestClock.adjust("1 second")
      const early = fiber.pollUnsafe()
      latest.timestamp = 1_060
      yield* TestClock.adjust("1 second")
      yield* Fiber.join(fiber)

      assert.isUndefined(early)
    }))

  it.effect("count from the step's own `since` when it has one", () =>
    Effect.gen(function*() {
      const client = chainAt({ timestamp: 1_030 })

      yield* waitFor(client, { seconds: 60n, since: 900n }, 5n, {})
    }))
})
