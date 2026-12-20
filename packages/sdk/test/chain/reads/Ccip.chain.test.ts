import { assert } from "@effect/vitest"
import { Records } from "@ensforge/sdk/effect"
import { Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("CCIP-Read on the Mainnet devnet", (it) => {
  it.effect(
    "reads an off-chain DNS name's records through its gateway, as the resolver answers them unencoded",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const records = yield* Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth"] }).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(records.texts, { url: "https://ensforge.com/dns" })
        assert.deepStrictEqual(records.addresses, { eth: accounts.alice.address })
      }),
    { meta: { cases: ["M:B10"] } }
  )

  it.effect(
    "fails with GatewayRequestFailed when the gateway answers HTTP 500, without strict too",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const error = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "fail")

          return yield* Effect.flip(Records.getText({ name: fixture.name, key: "url" }))
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "GatewayRequestFailed"])
      }),
    { meta: { cases: ["X01", "M:B11"] } }
  )

  it.effect(
    "stops a read waiting on a gateway that never answers when the read is interrupted",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const read = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "hang")

          return yield* Records.getText({ name: fixture.name, key: "url" }).pipe(Effect.timeoutOption("1 second"))
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.isTrue(Option.isNone(read))
      }),
    { meta: { cases: ["X12"] } }
  )
})
