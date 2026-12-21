import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Dns, Ensforge, Name, Records } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { texts } from "@ensforge/testing/internal/fixtures/values"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, http, namehash, numberToHex } from "viem"

import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Read options on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "reads a record as it was at a pinned block, sending every call at that block",
      () =>
        Effect.gen(function*() {
          const { l1 } = yield* mainnetClient
          const fixture = yield* l1.fixtures.byId("records.v1")
          const calls: Array<unknown> = []
          const layer = Ensforge.layer({
            chain: l1.chain,
            transports: {
              [l1.chainId]: http(l1.rpcUrl, {
                onFetchRequest: (_, init) => {
                  const body = JSON.parse(String(init.body))
                  for (const request of Array.isArray(body) ? body : [body]) {
                    if (request.method === "eth_call") calls.push(request.params[1])
                  }
                }
              })
            },
            deployment: DevnetClient.deployment(l1),
            publicRpc: false
          })
          const before = yield* l1.use((client) => client.getBlockNumber())

          yield* l1.send({
            account: Accounts.alice,
            to: factAddress(fixture.facts, "resolver"),
            data: encodeFunctionData({
              abi: Abis.v1.publicResolver,
              functionName: "setText",
              args: [namehash(fixture.name), "url", "https://changed.example"]
            })
          })
          const pinned = yield* Effect.all([
            Records.getText({ name: fixture.name, key: "url", blockNumber: before }),
            Name.get({ name: fixture.name, blockNumber: before })
          ]).pipe(Effect.provide(layer))
          const pinnedCalls = calls.splice(0)
          const latest = yield* Records.getText({ name: fixture.name, key: "url" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual([pinned[0], latest], [texts.url, "https://changed.example"])
          assert.strictEqual(pinned[1].status, "registered")
          assert.isAbove(pinnedCalls.length, 0)
          assert.deepStrictEqual(new Set(pinnedCalls), new Set([numberToHex(before)]))
        }),
      { meta: { cases: ["F05", "M:E4"] } }
    )
  })

  it.effect("reads the same records and state without Multicall3 and without batching", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")
      const { multicall3: _, ...contracts } = l1.chain.contracts ?? {}
      const plain = Ensforge.layer({
        chain: { ...l1.chain, contracts },
        transports: { [l1.chainId]: http(l1.rpcUrl) },
        deployment: DevnetClient.deployment(l1),
        batch: { multicall: false },
        publicRpc: false
      })
      const read = Effect.all([
        Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth", "btc"], contentHash: true }),
        Name.get({ name: fixture.name })
      ])

      const [expected, actual] = yield* Effect.all([read.pipe(Effect.provide(layer)), read.pipe(Effect.provide(plain))])

      assert.deepStrictEqual(actual, expected)
    }), { meta: { cases: ["M:F6", "M:F7"] } })

  it.effect(
    "reads ENSv2 names the same on an ENSv2-only deployment, and refuses what only ENSv1 has before any request",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v2")
        const { v1: _, ...deployment } = DevnetClient.deployment(l1)
        const v2Only = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment,
          publicRpc: false
        })
        const read = Effect.all([
          Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth"], contentHash: true }),
          Name.get({ name: fixture.name })
        ])

        const [expected, actual, error] = yield* Effect.all([
          read.pipe(Effect.provide(layer)),
          read.pipe(Effect.provide(v2Only)),
          Effect.flip(Dns.getStatus({ name: "example.com" })).pipe(Effect.provide(v2Only))
        ])

        assert.deepStrictEqual(actual, expected)
        assert.deepStrictEqual([error._tag, error.reason._tag], ["ConfigError", "UnsupportedOnDeployment"])
      }),
    { meta: { cases: ["M:F9"] } }
  )

  it.effect(
    "fails with CcipReadDisabled for a name only CCIP-Read answers, with ccipRead: false",
    () =>
      Effect.gen(function*() {
        const { l1 } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.offchain")
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: DevnetClient.deployment(l1),
          ccipRead: false,
          publicRpc: false
        })

        const error = yield* Effect.flip(Records.getAddress({ name: fixture.name })).pipe(Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["ConfigError", "CcipReadDisabled"])
      }),
    { meta: { cases: ["M:F4", "X13"] } }
  )

  it.effect(
    "fails with a typed error, not a decoding failure, for reads pinned before ENS was deployed",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")

        const errors = yield* Effect.all([
          Effect.flip(Records.getText({ name: fixture.name, key: "url", blockNumber: 1n })),
          Effect.flip(Name.get({ name: fixture.name, blockNumber: 1n }))
        ]).pipe(Effect.provide(layer))

        // The devnet starts from a state dump and, like a node without archive state, serves no state before it.
        assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag]), [
          ["ChainError", "RpcRequestFailed"],
          ["ChainError", "RpcRequestFailed"]
        ])
      }),
    { meta: { cases: ["T11"] } }
  )
})
