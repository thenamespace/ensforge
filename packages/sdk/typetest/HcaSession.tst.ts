import type { InputError } from "@ensforge/sdk"
import { HcaSession } from "@ensforge/sdk"
import { HcaSession as EffectHcaSession } from "@ensforge/sdk/effect"
import type * as Result from "effect/Result"
import { describe, expect, it } from "tstyche"

declare const session: HcaSession.Session

describe("HcaSession JSON", () => {
  it("writes a session as text and reads back a Session, failing with InputError", () => {
    expect(HcaSession.toJson(session)).type.toBe<string>()
    expect(HcaSession.fromJson("")).type.toBe<Result.Result<HcaSession.Session, InputError.InputError>>()
    expect(HcaSession.fromJsonUnsafe("")).type.toBe<HcaSession.Session>()
    expect(EffectHcaSession.fromJson("")).type.toBe<Result.Result<HcaSession.Session, InputError.InputError>>()
  })
})
