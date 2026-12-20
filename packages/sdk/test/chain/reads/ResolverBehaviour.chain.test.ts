import { assert } from "@effect/vitest"
import { Records, Resolver } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Reads against each resolver behaviour on the Mainnet devnet", (it) => {
  it.effect(
    "reads a name without a resolver as no records, and fails with ResolverNotFound with strict",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.none")

        const [address, info, error] = yield* Effect.all([
          Records.getAddress({ name: fixture.name }),
          Resolver.get({ name: fixture.name }),
          Effect.flip(Records.getAddress({ name: fixture.name, strict: true }))
        ]).pipe(Effect.provide(layer))

        assert.isNull(address)
        assert.isNull(info)
        assert.strictEqual(error.reason._tag, "ResolverNotFound")
      }),
    { meta: { cases: ["M:B13"] } }
  )

  it.effect(
    "reads an ENSv1 name whose resolver is an account as having none, which Resolver.get still reports",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.eoa")

        const [address, error, info] = yield* Effect.all([
          Records.getAddress({ name: fixture.name }),
          Effect.flip(Records.getAddress({ name: fixture.name, strict: true })),
          Resolver.get({ name: fixture.name, strict: true })
        ]).pipe(Effect.provide(layer))

        // After the launch the ENSv1 bridge answers for ENSv1 names, and finds no usable resolver behind them.
        assert.isNull(address)
        assert.strictEqual(error.reason._tag, "ResolverNotFound")
        assert.deepStrictEqual([info.address, info.kind], [accounts.bob.address, "custom"])
      }),
    { meta: { cases: ["M:B14", "R05"] } }
  )

  it.effect(
    "reads a resolver that cannot answer as no records, and fails with ResolverProfileUnsupported with strict",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = [
          "resolver.not-a-resolver",
          "resolver.reverting",
          "resolver.gas-burner",
          "resolver.returndata-bomb",
          "resolver.empty-answer",
          "resolver.malformed-answer",
          "resolver.unsupported-profile"
        ]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const reads = yield* Effect.forEach(fixtures, (fixture) =>
          Effect.all([
            Records.getAddress({ name: fixture.name }),
            Effect.flip(Records.getAddress({ name: fixture.name, strict: true }))
          ])).pipe(Effect.provide(layer))

        for (const [index, [address, error]] of reads.entries()) {
          assert.isNull(address, ids[index])
          assert.strictEqual(error.reason._tag, "ResolverProfileUnsupported", ids[index])
        }
      }),
    { meta: { cases: ["R06", "M:B15", "R08", "R13", "R14", "R07", "M:B17", "R15", "R09"] } }
  )

  it.effect("reads the address of a resolver without ERC-165", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("resolver.no-erc165")

      const address = yield* Records.getAddress({ name: fixture.name, strict: true }).pipe(Effect.provide(layer))

      assert.strictEqual(address, accounts.alice.address)
    }), { meta: { cases: ["R11"] } })

  it.effect("never follows an OffchainLookup another contract sent to an address", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("resolver.spoofed-offchain-lookup")

      const error = yield* Effect.flip(Records.getAddress({ name: fixture.name })).pipe(Effect.provide(layer))

      assert.strictEqual(error._tag, "GatewayError")
    }), { meta: { cases: ["M:B12", "X05"] } })

  it.effect(
    "reads a subname through its parent's extended resolver, and a subname's own resolver before it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.wildcard")
        const child = String(fixture.facts["wildcardChild"])
        const exact = String(fixture.facts["exact"])

        const [childAddress, childInfo, exactAddress, exactInfo] = yield* Effect.all([
          Records.getAddress({ name: child, strict: true }),
          Resolver.get({ name: child, strict: true }),
          Records.getAddress({ name: exact, strict: true }),
          Resolver.get({ name: exact, strict: true })
        ]).pipe(Effect.provide(layer))

        // The parent's resolver answers only for the child's own node: it holds no address for the parent's.
        assert.strictEqual(childAddress, getAddress(String(fixture.facts["wildcardAddress"])))
        assert.deepStrictEqual([childInfo.address, childInfo.inherited, childInfo.kind], [
          fixture.facts["resolver"],
          true,
          "extended"
        ])
        assert.strictEqual(exactAddress, accounts.carol.address)
        assert.deepStrictEqual([exactInfo.inherited, exactInfo.kind], [false, "public-resolver"])
      }),
    { meta: { cases: ["M:B9", "R01", "R03", "R04"] } }
  )
})
