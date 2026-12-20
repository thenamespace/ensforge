import { useRegister, useSetRecords, useSignClaim, useWrite } from "@ensforge/react"
import type { PrimaryName, Registration, Write } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"

const write = Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } })

describe("useWrite", () => {
  it("sends write values, alone or merged, and resolves with the send's result", () => {
    const { sendAsync } = useWrite()

    expect(sendAsync).type.toBeCallableWith(write)
    expect(sendAsync).type.toBeCallableWith([write, write])
    expect(sendAsync(write)).type.toBe<Promise<Write.Write.Result<unknown>>>()
  })

  it("rejects plain options", () => {
    expect(useWrite().sendAsync).type.not.toBeCallableWith({ name: "alice.eth" })
  })
})

describe("named write hooks", () => {
  it("take their constructor's options and keep its value", () => {
    expect(useSetRecords().send).type.toBeCallableWith({ name: "alice.eth", texts: { url: "https://alice.xyz" } })
    expect(useSetRecords().send).type.not.toBeCallableWith({ texts: { url: "https://alice.xyz" } })
    expect(useRegister().data).type.toBe<Write.Write.Result<Registration.register.Output> | undefined>()
  })

  it("resolve a claim signature without a write result", () => {
    expect(useSignClaim().sendAsync({ name: "alice.eth", chainIds: [8453] })).type.toBe<
      Promise<PrimaryName.signClaim.ReturnType>
    >()
  })
})
