import { assert } from "@effect/vitest"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { Mainnet } from "../../devnet/index.ts"

DevnetTest.layer(Mainnet)("Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("runs its Ethereum chain on the local chain id", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")

        const chainId = yield* l1.use((client) => client.getChainId())

        assert.strictEqual(chainId, 31337)
      }))
  })
})
