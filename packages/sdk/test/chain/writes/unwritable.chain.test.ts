import { assert } from "@effect/vitest"
import { Records, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, parseAbi } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "./writes.test-utils.ts"

// `OffchainWriteResolver.Mode`: how the mock refuses every write.
const mode = {
  offchainLookup: 0,
  storageHandledByL2: 1,
  storageHandledByDatabase: 2,
  handledOnchain: 3,
  handledOffchain: 4,
  emptyRevert: 5
} as const

// Points `records.v1` at the mock that refuses writes in `refusal`'s way, with a text record to write there.
const offchainWriter = Effect.fnUntraced(function*(refusal: number) {
  const { l1, layer } = yield* signerOn(accounts.alice)
  const { name } = yield* l1.fixtures.byId("records.v1")
  const resolver = l1.mocks.resolvers.offchainWriter.address
  yield* l1.send({
    account: accounts.alice,
    to: resolver,
    data: encodeFunctionData({ abi: parseAbi(["function setMode(uint8)"]), functionName: "setMode", args: [refusal] })
  })

  return { layer, resolver, write: Records.set({ name, resolver, texts: { url: "https://offchain.example" } }) }
})

DevnetTest.layer(Mainnet)("Record writes a resolver cannot take, on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "refuses records an extended resolver declares no profile for",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("resolver.offchain")

          const error = yield* Effect.flip(Write.prepare(Records.set({ name, texts: { url: "https://lost.example" } })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(error._tag, "ResolverError")
          assert.strictEqual(error.reason._tag, "ResolverProfileUnsupported")
        }),
      { meta: { cases: ["M:B10", "X16"] } }
    )

    it.effect(
      "refuses the data records and the clear the 2020 public resolver predates, and plans the rest",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("resolver.2020")

          const { data, clear, texts } = yield* Effect.all({
            data: Effect.flip(Write.prepare(Records.set({ name, data: { "eth.ens.example": "0x12" } }))),
            clear: Effect.flip(Write.prepare(Records.set({ name, clear: true }))),
            texts: Write.prepare(Records.set({ name, texts: { url: "https://2020.example" } }))
          }).pipe(Effect.provide(layer))

          assert.strictEqual(data.reason._tag, "ResolverProfileUnsupported")
          assert.strictEqual(clear.reason._tag, "ResolverProfileUnsupported")
          assert.strictEqual(texts.calls.length, 1)
        }),
      { meta: { cases: ["M:B2", "K31"] } }
    )

    it.effect.each(
      [
        ["an OffchainLookup (EIP-3668)", mode.offchainLookup],
        ["StorageHandledByL2 (ERC-5559)", mode.storageHandledByL2],
        ["StorageHandledByOffChainDatabase (ERC-5559)", mode.storageHandledByDatabase],
        ["a revert without a reason from an extended resolver", mode.emptyRevert]
      ] as const
    )(
      "says the records live elsewhere when the resolver refuses a write with %s",
      ([, refusal]) =>
        Effect.gen(function*() {
          const { layer, write } = yield* offchainWriter(refusal)

          const simulation = yield* Write.simulate(write).pipe(Effect.provide(layer))

          assert.isFalse(simulation.ok)
          assert.strictEqual(simulation.steps[0]?.error?._tag, "ResolverError")
          assert.strictEqual(simulation.steps[0]?.error?.reason._tag, "ResolverOffchain")
        }),
      { meta: { cases: ["X16"] } }
    )

    it.effect("plans an ERC-7884 write as an off-chain step before the resolver switch", () =>
      Effect.gen(function*() {
        const { layer, write } = yield* offchainWriter(mode.handledOffchain)

        const plan = yield* Write.prepare(write).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.steps.map((step) => step.id), ["records", "resolver"])
        assert.strictEqual(plan.steps[0]?.offchain?.url, "https://gateway.example/records")
        assert.deepStrictEqual(plan.steps[0]?.calls, [])
      }))

    it.effect("follows an ERC-7884 handler on another chain, which the client must reach", () =>
      Effect.gen(function*() {
        const { layer, write } = yield* offchainWriter(mode.handledOnchain)

        const error = yield* Effect.flip(Write.prepare(write)).pipe(Effect.provide(layer))

        assert.deepInclude(error.reason, { _tag: "ChainNotConfigured", chainId: 8453 })
      }))
  })
})
