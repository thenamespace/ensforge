import { assert } from "@effect/vitest"
import { Name, Records } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import type { Hex } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Name reads of unusual labels on the Mainnet devnet", (it) => {
  it.effect("reads labels longer than DNS allows, up to 255 bytes", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixtures = yield* Effect.forEach(
        ["hierarchy.label-63", "hierarchy.label-64", "hierarchy.label-255"],
        l1.fixtures.byId
      )

      const states = yield* Effect.forEach(fixtures, (fixture) => Name.get({ name: fixture.name })).pipe(
        Effect.provide(layer)
      )

      for (const [index, state] of states.entries()) {
        assert.deepStrictEqual([state.name, state.status, state.owner], [
          fixtures[index]?.name,
          "registered",
          accounts.bob.address
        ])
      }
    }), { meta: { cases: ["H01", "H02"] } })

  it.effect(
    "reads names known only by a label's hash, keeps the label encoded, and finds no label for the hash",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        // A label with a dot, one that reads like an encoded label, one that is not UTF-8, one that does not
        // normalize, and one never revealed.
        const fixtures = yield* Effect.forEach([
          "hierarchy.label-with-dot",
          "hierarchy.label-literal-hex",
          "hierarchy.label-invalid-utf8",
          "hierarchy.label-unnormalized",
          "hierarchy.label-unknown"
        ], l1.fixtures.byId)

        const reads = yield* Effect.forEach(fixtures, (fixture) =>
          Effect.all([
            Name.get({ name: fixture.name }),
            Name.getLabel({ labelhash: `0x${fixture.name.slice(1, 65)}` as Hex })
          ])).pipe(Effect.provide(layer))

        for (const [index, [state, label]] of reads.entries()) {
          assert.deepStrictEqual([state.name, state.status, state.owner, label], [
            fixtures[index]?.name,
            "registered",
            accounts.bob.address,
            null
          ])
        }
      }),
    { meta: { cases: ["H04", "H05", "H06", "H10", "L32", "M:C8"] } }
  )

  it.effect(
    "reads the normalized spelling of a name registered under another as a different name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("hierarchy.label-unnormalized")
        const parent = fixture.name.slice(fixture.name.indexOf(".") + 1)

        const state = yield* Name.get({ name: `${String(fixture.facts["label"])}.${parent}` }).pipe(
          Effect.provide(layer)
        )

        // `Nick` normalizes to `nick`, whose labelhash nobody registered.
        assert.deepStrictEqual([state.name, state.status], [`nick.${parent}`, "available"])
      }),
    { meta: { cases: ["L32"] } }
  )

  it.effect(
    "reads names with a label over 255 bytes or a long full name as unset, without failing",
    () =>
      Effect.gen(function*() {
        const { layer } = yield* mainnetClient
        const names = [
          `${"a".repeat(300)}.eth`,
          `${Array.from({ length: 10 }, (_, i) => String(i).repeat(63)).join(".")}.eth`
        ]

        const reads = yield* Effect.forEach(names, (name) =>
          Effect.all([Name.get({ name }), Records.getText({ name, key: "url" })])).pipe(Effect.provide(layer))

        for (const [state, url] of reads) {
          assert.deepStrictEqual([state.status, state.owner, url], ["available", null, null])
        }
      }),
    { meta: { cases: ["H03", "H23"] } }
  )

  it.effect("reads a name as written and as it normalizes as the same name", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v1.unwrapped")
      const label = fixture.name.slice(0, fixture.name.indexOf("."))

      const [written, normalized] = yield* Effect.all([
        Name.get({ name: `${label.toUpperCase()}.ETH` }),
        Name.get({ name: fixture.name })
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual(written, normalized)
    }), { meta: { cases: ["M:C7"] } })
})
