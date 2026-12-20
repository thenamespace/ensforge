import { Read } from "@ensforge/react"
import type { EnsforgeError, Records as PromiseRecords } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

declare const needsOther: (options: { readonly name: string }) => Effect.Effect<string, never, "Other">

const text = Read.make({ key: "Records.getText", run: Records.getText })

describe("Read.make", () => {
  it("infers the options, value and error of an sdk Effect read", () => {
    expect<Read.Read.Options<typeof text>>().type.toBe<PromiseRecords.getText.Parameters>()
    expect<Read.Read.Success<typeof text>>().type.toBe<string | null>()
    expect<Read.Read.Error<typeof text>>().type.toBe<EnsforgeError.EnsforgeError>()
  })

  it("rejects a run that needs a service other than Ensforge", () => {
    expect(Read.make).type.not.toBeCallableWith({ key: "x", run: needsOther })
  })
})

describe("Read.isRead", () => {
  it("narrows to a read", () => {
    const u: unknown = text

    if (Read.isRead(u)) expect(u).type.toBe<Read.Read<never, unknown, unknown>>()
  })
})
