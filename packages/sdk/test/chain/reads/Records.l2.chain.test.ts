import { assert } from "@effect/vitest"
import { Records } from "@ensforge/sdk/effect"
import { L2 } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { l2Records } from "@ensforge/testing/internal/fixtures/builders/l2"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { l2Client, l2Names } from "./reads.test-utils.ts"

// Every family's registered names, which the fixtures gave an ETH address and a `url`.
const activeNames = Effect.map(
  Effect.forEach(
    l2Names,
    (name) =>
      Effect.map(Devnet.chain(L2, name), (chain) => chain.l2Fixtures.where({ kind: "l2-name", state: "active" }))
  ),
  (fixtures) => fixtures.flat()
)

DevnetTest.layer(L2)("Records reads of L2 names", (it) => {
  it.effect(
    "reads every family's records from the name's resolver on its L2",
    () =>
      Effect.gen(function*() {
        const { layer } = yield* l2Client()
        const fixtures = yield* activeNames

        const records = yield* Effect.forEach(fixtures, (fixture) =>
          Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth"] })).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          records.map(({ addresses, texts }) => [texts.url, addresses.eth]),
          fixtures.map((fixture) => {
            const expected = l2Records(fixture.name, factAddress(fixture.facts, "owner"))

            return [expected.url, expected.eth]
          })
        )
      }),
    { meta: { cases: ["N01", "N06", "N09", "N11", "N13", "N14", "N15"] } }
  )

  it.effect(
    "reads the same records through the family's gateway when the client does not reach the L2",
    () =>
      Effect.gen(function*() {
        const [direct, ethereum] = yield* Effect.all([l2Client(), l2Client({ l1Only: true })])
        const fixtures = yield* activeNames

        const read = (name: string) => Records.getText({ name, key: "url" })
        const onL2 = yield* Effect.forEach(fixtures, ({ name }) => read(name)).pipe(Effect.provide(direct.layer))
        const throughGateway = yield* Effect.forEach(fixtures, ({ name }) => read(name)).pipe(
          Effect.provide(ethereum.layer)
        )

        assert.deepStrictEqual(throughGateway, onL2)
      }),
    { meta: { cases: ["N18"] } }
  )

  it.effect(
    "fails with ChainNotConfigured for an L2 the client does not reach, with strict",
    () =>
      Effect.gen(function*() {
        const { l2, layer } = yield* l2Client({ l1Only: true })
        const fixture = yield* l2.base.l2Fixtures.byId("namespaces.basenames.active")

        const error = yield* Effect.flip(Records.getText({ name: fixture.name, key: "url", strict: true })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual([error._tag, error.reason._tag, error.chainId], [
          "ConfigError",
          "ChainNotConfigured",
          l2.base.chainId
        ])
      }),
    { meta: { cases: ["N18"] } }
  )
})
