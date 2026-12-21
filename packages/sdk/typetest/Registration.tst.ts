import type { Ensforge, Write } from "@ensforge/sdk"
import { Registration, Write as PromiseWrite } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const ens: Ensforge.Ensforge
declare const token: Address

describe("Registration.renew", () => {
  it("takes a duration or an expiry to renew to, never both or neither", () => {
    expect(Registration.renew).type.toBeCallableWith({ names: "nick.eth", duration: 1n })
    expect(Registration.renew).type.toBeCallableWith({ names: "nick.eth", until: 1n })
    expect(Registration.renew).type.not.toBeCallableWith({ names: "nick.eth", duration: 1n, until: 1n })
    expect(Registration.renew).type.not.toBeCallableWith({ names: "nick.eth" })
  })
})

describe("Registration.register", () => {
  it("pays in USDC, DAI or a token address", () => {
    expect(Registration.register).type.toBeCallableWith({ names: "nick.eth", duration: 1n, paymentToken: "usdc" })
    expect(Registration.register).type.toBeCallableWith({ names: "nick.eth", duration: 1n, paymentToken: "dai" })
    expect(Registration.register).type.toBeCallableWith({ names: "nick.eth", duration: 1n, paymentToken: token })
    expect(Registration.register).type.not.toBeCallableWith({ names: "nick.eth", duration: 1n, paymentToken: "eth" })
  })

  it("sends to the registration's output and errors", () => {
    expect(PromiseWrite.send(ens, Registration.register({ names: "nick.eth", duration: 1n }))).type.toBe<
      Promise<Write.Write.Result<Registration.register.Output>>
    >()
    expect<Write.Write.Error<ReturnType<typeof Registration.register>>>().type.toBe<
      Registration.register.ErrorType
    >()
  })
})
