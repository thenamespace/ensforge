import { assert } from "@effect/vitest"
import { Name, Records, Resolver } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, labelhash, namehash } from "viem"

import { Abis } from "@ensforge/contracts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("every read at once", (it) => {
  it.effect(
    "gives each read the same result whether it runs alone or batched with the others",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [v1, v2] = yield* Effect.forEach(["records.v1", "records.v2"], l1.fixtures.byId)

        // Every phase 5 read of an ENSv1 and an ENSv2 name. Running them together batches their calls into shared
        // multicalls, so a result must never leak into another read's.
        const reads = [v1, v2].flatMap(({ name }) => [
          Name.get({ name }),
          Name.getLocation({ name }),
          Records.get({ name, texts: ["url", "avatar"], addresses: ["eth", "btc"], contentHash: true, abi: true }),
          Records.getText({ name, key: "url" }),
          Records.getAddress({ name }),
          Records.getContentHash({ name }),
          Resolver.get({ name }),
          Resolver.resolve({
            name,
            data: encodeFunctionData({
              abi: Abis.shared.textResolver,
              functionName: "text",
              args: [namehash(name), "url"]
            })
          })
        ])
        const labels = [Name.getLabel({ labelhash: labelhash("records-v2") })]

        const sequential = yield* Effect.all([...reads, ...labels]).pipe(Effect.provide(layer))
        const concurrent = yield* Effect.all([...reads, ...labels], { concurrency: "unbounded" }).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(concurrent, sequential)
        assert.strictEqual(sequential.at(-1), "records-v2")
      }),
    { meta: { cases: ["F05"] } }
  )
})
