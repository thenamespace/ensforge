import type { Ensforge, EnsforgeError } from "@ensforge/sdk"
import { PrimaryName } from "@ensforge/sdk"
import { type Ensforge as EffectEnsforge, PrimaryName as EffectPrimaryName } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

declare const ens: Ensforge.Ensforge

const address = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"

type Read<A> = Effect.Effect<A, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>

describe("PrimaryName.get", () => {
  it("answers null unless strict", async () => {
    expect(await PrimaryName.get(ens, { address })).type.toBe<string | null>()
    expect(await PrimaryName.get(ens, { address, strict: true })).type.toBe<string>()
    expect(EffectPrimaryName.get({ address })).type.toBe<Read<string | null>>()
    expect(EffectPrimaryName.get({ address, strict: true })).type.toBe<Read<string>>()
  })

  // Non-EVM coins type-check as any coin does; the read rejects them at runtime.
  it("takes any coin, a chain or the default name", () => {
    expect(PrimaryName.get).type.toBeCallableWith(ens, { address, coin: "default" })
    expect(PrimaryName.get).type.toBeCallableWith(ens, { address, coin: { chainId: 8453 } })
    expect(PrimaryName.get).type.toBeCallableWith(ens, { address, coin: "btc" })
    expect(PrimaryName.get).type.not.toBeCallableWith(ens, { address, coin: 60 })
  })

  it("takes an abort signal only in the Promise API", () => {
    expect(PrimaryName.get).type.toBeCallableWith(ens, { address, signal: AbortSignal.timeout(1000) })
    expect(EffectPrimaryName.get).type.not.toBeCallableWith({ address, signal: AbortSignal.timeout(1000) })
  })
})
