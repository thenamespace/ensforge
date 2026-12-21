import type { ChainError, Ensforge, EnsforgeError, NameError, Plan, Write } from "@ensforge/sdk"
import { Write as PromiseWrite } from "@ensforge/sdk"
import { Write as EffectWrite } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const deploy: Write.Write<Address, NameError.NameError>
declare const set: Write.Write<void, ChainError.ChainError>
declare const plan: Plan.Plan
declare const ens: Ensforge.Ensforge
declare const hca: Write.Write.Via<NameError.NameError>

describe("Write.Success", () => {
  it("is a write's value, a tuple of values for a tuple, and nothing for a plan", () => {
    expect<Write.Write.Success<typeof deploy>>().type.toBe<Address>()
    expect<Write.Write.Success<readonly [typeof deploy, typeof set]>>().type.toBe<[Address, void]>()
    expect<Write.Write.Success<Plan.Plan>>().type.toBe<void>()
  })
})

describe("Write.Error", () => {
  it("is a write's errors, their union for a tuple, and any ensforge error for a plan", () => {
    expect<Write.Write.Error<typeof deploy>>().type.toBe<NameError.NameError>()
    expect<Write.Write.Error<readonly [typeof deploy, typeof set]>>().type.toBe<
      NameError.NameError | ChainError.ChainError
    >()
    expect<Write.Write.Error<Plan.Plan>>().type.toBe<EnsforgeError.EnsforgeError>()
  })
})

describe("Write.send", () => {
  it("types the value and errors of what it sends", () => {
    expect(EffectWrite.send([deploy, set])).type.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<[Address, void]>, NameError.NameError | Write.Write.SendError, unknown>
    >()
    expect(EffectWrite.send(plan)).type.toBeAssignableTo<Effect.Effect<Write.Write.Result<void>, unknown, unknown>>()
  })

  it("keeps a write covariant in its value and errors", () => {
    expect(deploy).type.toBeAssignableTo<Write.Write<unknown, EnsforgeError.EnsforgeError>>()
    expect(set).type.not.toBeAssignableTo<Write.Write<Address>>()
  })

  it("returns a tuple of values for a tuple of writes in the Promise API", () => {
    expect(PromiseWrite.send(ens, [deploy, set])).type.toBe<Promise<Write.Write.Result<[Address, void]>>>()
  })

  it("adds a route's errors to the Effect API's only when it is passed as `via`", () => {
    expect(EffectWrite.send(set)).type.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<void>, ChainError.ChainError | Write.Write.SendError, unknown>
    >()
    expect(EffectWrite.send(set, { via: hca })).type.not.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<void>, ChainError.ChainError | Write.Write.SendError, unknown>
    >()
    expect(EffectWrite.send(set, { via: hca })).type.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<void>, NameError.NameError | Write.Write.SendError, unknown>
    >()
  })

  it("keeps a route covariant in its errors", () => {
    expect(hca).type.not.toBeAssignableTo<Write.Write.Via<never>>()
    expect(EffectWrite.via({ id: "relay" })).type.toBe<Write.Write.Via<never>>()
  })
})
