import { assert } from "@effect/vitest"
import { Records } from "@ensforge/sdk/effect"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { Devnet, Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import { l2Client } from "./reads.test-utils.ts"

// A client that does not reach Base reads Basenames through their L1Resolver and its CCIP-Read gateway.
DevnetTest.layer(L2)("L2 namespace gateways on the L2 devnet", (it) => {
  const basename = Effect.gen(function*() {
    const { l2, layer } = yield* l2Client({ l1Only: true })
    const l1 = yield* Devnet.chain(L2, "l1")
    const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")

    return { l1, layer, name: fixture.name }
  })

  it.effect(
    "fails with GatewayRequestFailed when the namespace's gateway answers HTTP 500",
    () =>
      Effect.gen(function*() {
        const { l1, layer, name } = yield* basename

        const error = yield* Effect.gen(function*() {
          yield* l1.gateways.override("basenames", "fail")

          return yield* Effect.flip(Records.getText({ name, key: "url" }))
        }).pipe(Snapshot.isolated(L2), Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "GatewayRequestFailed"])
      }),
    { meta: { cases: ["N19"] } }
  )

  it.effect(
    "fails with GatewayResponseInvalid when the resolver rejects the gateway's signature",
    () =>
      Effect.gen(function*() {
        const { l1, layer, name } = yield* basename

        const error = yield* Effect.gen(function*() {
          yield* l1.gateways.override("basenames", "tamper")

          return yield* Effect.flip(Records.getText({ name, key: "url" }))
        }).pipe(Snapshot.isolated(L2), Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "GatewayResponseInvalid"])
      }),
    { meta: { cases: ["N19", "X14"] } }
  )

  it.effect(
    "stops a read waiting on a namespace's gateway that never answers when the read is interrupted",
    () =>
      Effect.gen(function*() {
        const { l1, layer, name } = yield* basename

        const read = yield* Effect.gen(function*() {
          yield* l1.gateways.override("basenames", "hang")

          return yield* Records.getText({ name, key: "url" }).pipe(Effect.timeoutOption("1 second"))
        }).pipe(Snapshot.isolated(L2), Effect.provide(layer))

        assert.isTrue(Option.isNone(read))
      }),
    { meta: { cases: ["N19", "X12"] } }
  )
})
