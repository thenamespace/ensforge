import { assert, layer } from "@effect/vitest"
import { CoinType, PrimaryName, Records, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { baseSepolia } from "viem/chains"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("primaryName")
const second = accountOf("primaryName", "second")
const own = `${label("primaryName", "own")}.eth`
const claimed = `${label("primaryName", "claimed")}.eth`
const onBase = { chainId: baseSepolia.id } as const
const baseCoin = Result.getOrThrow(CoinType.fromChainId(baseSepolia.id)).toString()
// An address nobody controls, so it never has a primary name.
const nobody = "0x000000000000000000000000000000000000dEaD"

layer(liveClient("primaryName"), { excludeTestServices: true })("PrimaryName on Sepolia and Base Sepolia", (it) => {
  it.effect("sets the signer's Ethereum primary name, read back after the forward check", () =>
    Effect.gen(function*() {
      yield* register("primaryName", {
        names: [own, claimed],
        records: { addresses: { eth: signer.address, [baseCoin]: signer.address } }
      })
      yield* Write.send(Records.set({ name: claimed, addresses: { eth: second.address, [baseCoin]: second.address } }))

      yield* Write.send(PrimaryName.set({ name: own }))
      const primary = yield* PrimaryName.get({ address: signer.address, strict: true })

      assert.strictEqual(primary, own)
    }))

  it.effect("sets the signer's Base Sepolia primary name on Base Sepolia", () =>
    Effect.gen(function*() {
      const { plan } = yield* Write.send(PrimaryName.set({ name: own, coin: onBase }))

      const primary = yield* PrimaryName.get({ address: signer.address, coin: onBase })

      assert.strictEqual(plan.chainId, baseSepolia.id)
      assert.strictEqual(primary, own)
    }))

  it.effect("relays the second account's signed claim on Base Sepolia from the signer", () =>
    Effect.gen(function*() {
      const signed = yield* PrimaryName.signClaim({ name: claimed, chainIds: [baseSepolia.id] }).pipe(
        Effect.provide(liveClient("primaryName", { role: "second" }))
      )

      yield* Write.send(PrimaryName.set({ ...signed, coin: onBase }))
      const primary = yield* PrimaryName.get({ address: second.address, coin: onBase })

      assert.deepInclude(signed.claim, { address: second.address, name: claimed, chainIds: [baseSepolia.id] })
      assert.strictEqual(primary, claimed)
    }))

  it.effect("reads many primary names at once, null for an address without one", () =>
    Effect.gen(function*() {
      const addresses = [signer.address, second.address, nobody]

      const ethereum = yield* PrimaryName.getMany({ addresses })
      const base = yield* PrimaryName.getMany({ addresses, coin: onBase })

      assert.deepStrictEqual(ethereum, [own, null, null])
      assert.deepStrictEqual(base, [own, claimed, null])
    }))

  it.effect("treats a primary name that resolves to another address as unverified", () =>
    Effect.gen(function*() {
      const refused = yield* Effect.flip(Write.prepare(PrimaryName.set({ name: claimed })))

      yield* Write.send(PrimaryName.set({ name: claimed, verify: false }))
      const verified = yield* PrimaryName.get({ address: signer.address })
      const stored = yield* PrimaryName.get({ address: signer.address, verify: false })
      const strict = yield* Effect.flip(PrimaryName.get({ address: signer.address, strict: true }))

      assert.deepStrictEqual([refused._tag, refused.reason._tag], ["ResolverError", "PrimaryNameMismatch"])
      assert.isNull(verified)
      assert.strictEqual(stored, claimed)
      assert.strictEqual(strict.reason._tag, "PrimaryNameMismatch")
    }))
})
