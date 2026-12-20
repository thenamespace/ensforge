import { Subname } from "@ensforge/sdk"
import type { Write } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"

describe("Subname.create", () => {
  it("takes registry role names and NameWrapper fuse names only", () => {
    expect(Subname.create).type.toBeCallableWith({ name: "a.alice.eth", roles: ["setResolver", "unregister"] })
    expect(Subname.create).type.toBeCallableWith({ name: "a.alice.eth", fuses: ["parentCannotControl"] })
    expect(Subname.create).type.not.toBeCallableWith({ name: "a.alice.eth", roles: ["setText"] })
    expect(Subname.create).type.not.toBeCallableWith({ name: "a.alice.eth", fuses: ["cannotFly"] })
  })

  it("is a write that returns nothing beyond hashes", () => {
    expect(Subname.remove({ name: "a.alice.eth" })).type.toBe<Write.Write<void, Subname.remove.ErrorType>>()
  })
})
