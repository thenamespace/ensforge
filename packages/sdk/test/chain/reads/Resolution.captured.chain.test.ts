import { assert } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { Ensforge, Records } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { Captured } from "../../devnet/index.ts"
import { recordedGateways } from "../captured.test-utils.ts"

// A client on a captured network with its real deployment. The captured state holds only what the recorded
// resolutions read, so these tests read records through the Universal Resolver and nothing else.
const capturedClient = (network: "mainnet" | "sepolia") =>
  Effect.map(
    Devnet.chain(Captured, network),
    (chain) =>
      Ensforge.layer({ chain: chain.chain, transports: { [chain.chainId]: http(chain.rpcUrl) }, publicRpc: false })
  )

DevnetTest.layer(Captured)("Resolution against mainnet's and Sepolia's real contracts", (it) => {
  it.layer(recordedGateways)((it) => {
    it.effect(
      "resolves names through their real resolvers, on-chain and through CCIP-Read",
      () =>
        Effect.gen(function*() {
          const [mainnet, sepolia] = yield* Effect.all([capturedClient("mainnet"), capturedClient("sepolia")])

          const [raffy, jesse] = yield* Effect.all([
            Records.get({ name: "raffy.eth", addresses: ["eth"] }),
            Records.get({ name: "jesse.base.eth", addresses: ["eth"] })
          ]).pipe(Effect.provide(mainnet))
          const nick = yield* Records.getAddress({ name: "nick.eth", strict: true }).pipe(Effect.provide(sepolia))

          assert.strictEqual(raffy.addresses.eth, "0x51050ec063d393217B436747617aD1C2285Aeeee")
          assert.strictEqual(jesse.addresses.eth, "0x2211d1D0020DAEA8039E46Cf1367962070d77DA9")
          assert.strictEqual(nick, "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5")
        }),
      { meta: { cases: ["F03"] } }
    )

    it.effect(
      "reports a Basename's L1Resolver as its resolver, not ENSv2's ENSv1 bridge",
      () =>
        Effect.gen(function*() {
          const layer = yield* capturedClient("mainnet")

          const records = yield* Records.get({ name: "jesse.base.eth", addresses: ["eth"] }).pipe(
            Effect.provide(layer)
          )

          assert.strictEqual(records.resolver, Deployments.namespaces.basenames.mainnet.l1Resolver)
          assert.notStrictEqual(records.resolver, Deployments.mainnet.v2.migration.ensV1Resolver)
        }),
      { meta: { cases: ["R29"] } }
    )

    it.effect(
      "unwraps the Universal Resolver's ResolverError for a DNS name without an ENS1 record into ResolverNotFound",
      () =>
        Effect.gen(function*() {
          const layer = yield* capturedClient("mainnet")

          const errors = yield* Effect.all([
            Effect.flip(Records.getText({ name: "ens.domains", key: "url", strict: true })),
            Effect.flip(Records.getAddress({ name: "ens.domains", strict: true }))
          ]).pipe(Effect.provide(layer))

          assert.deepStrictEqual(
            errors.map((error) => [error._tag, error.reason._tag, error.ensName]),
            Array.from({ length: 2 }, () => ["ResolverError", "ResolverNotFound", "ens.domains"])
          )
        }),
      { meta: { cases: ["M:F2"] } }
    )

    it.effect(
      "reads a DNS name without an ENS1 record as no records, without strict",
      () =>
        Effect.gen(function*() {
          const layer = yield* capturedClient("mainnet")

          const records = yield* Records.get({ name: "ens.domains", texts: ["url"], addresses: ["eth"] }).pipe(
            Effect.provide(layer)
          )

          assert.deepStrictEqual([records.texts.url, records.addresses.eth], [null, null])
        }),
      { meta: { cases: ["M:F2"] } }
    )
  })
})
