import type { HcaError, Records, Write } from "@ensforge/sdk"
import { Hca, HcaExecutor as PromiseHcaExecutor } from "@ensforge/sdk"
import { HcaExecutor, Write as EffectWrite } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

declare class RelayerDown {
  readonly _tag: "RelayerDown"
}
declare const relayer: HcaExecutor.HcaExecutor<RelayerDown>
declare const set: Write.Write<void, Records.set.ErrorType>

describe("Hca.route", () => {
  it("fails with HcaError, and with the errors of the executors it is given", () => {
    expect(Hca.route()).type.toBe<Write.Write.Via<HcaError.HcaError>>()
    expect(Hca.route({ executors: [PromiseHcaExecutor.owner()] })).type.toBe<Write.Write.Via<HcaError.HcaError>>()
    expect(Hca.route({ executors: [relayer] })).type.toBe<Write.Write.Via<HcaError.HcaError | RelayerDown>>()
  })

  it("adds its errors to the Effect send only when passed as `via`", () => {
    expect(EffectWrite.send(set, { via: Hca.route({ executors: [relayer] }) })).type.toBeAssignableTo<
      Effect.Effect<
        Write.Write.Result<void>,
        Records.set.ErrorType | Write.Write.SendError | HcaError.HcaError | RelayerDown,
        unknown
      >
    >()
    expect(EffectWrite.send(set)).type.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<void>, Records.set.ErrorType | Write.Write.SendError, unknown>
    >()
    expect(EffectWrite.send(set, { via: Hca.route() })).type.not.toBeAssignableTo<
      Effect.Effect<Write.Write.Result<void>, Records.set.ErrorType | Write.Write.SendError, unknown>
    >()
  })
})

describe("HcaExecutor.make", () => {
  it("types an Effect executor by its members' errors, and a Promise executor with HcaError", () => {
    expect(HcaExecutor.make({ id: "x", capabilities: { sessions: false, sponsorship: false, deploys: false } })).type
      .toBe<HcaExecutor.HcaExecutor<never>>()
    expect(PromiseHcaExecutor.make({ id: "x", capabilities: { sessions: false, sponsorship: false, deploys: false } }))
      .type.toBe<PromiseHcaExecutor.HcaExecutor<HcaError.HcaError>>()
    expect<PromiseHcaExecutor.HcaExecutor.Error<typeof relayer>>().type.toBe<RelayerDown>()
  })
})
