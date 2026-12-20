import type { Ensforge } from "@ensforge/sdk"
import { Role } from "@ensforge/sdk"
import { type Ensforge as EffectEnsforge, Role as EffectRole } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { pipe } from "effect/Function"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const ens: Ensforge.Ensforge
declare const account: Address

describe("Role writes", () => {
  it("take only the target's role names", () => {
    expect(Role.grant).type.toBeCallableWith({ target: "resolver", root: true, grantee: account, roles: ["setAddr"] })
    expect(Role.grant).type.not.toBeCallableWith({
      target: "registry",
      name: "a.eth",
      grantee: account,
      roles: ["setAddr"]
    })
    expect(Role.revoke).type.toBeCallableWith({ target: "registry", name: "a.eth", holder: account, roles: BigInt(1) })
    expect(Role.revoke).type.not.toBeCallableWith({
      target: "registry",
      name: "a.eth",
      holder: account,
      roles: ["setText"]
    })
  })
})

describe("Role.get", () => {
  it("names the roles of its target's table (Q10.4)", () => {
    expect(Role.get(ens, { account, target: "resolver", root: true, name: "a.eth" })).type.toBe<
      Promise<Role.Assignment<"resolver">>
    >()
    expect(EffectRole.get({ account, target: "registry", name: "a.eth" })).type.toBe<
      Effect.Effect<Role.Assignment<"registry">, Role.get.ErrorType, EffectEnsforge.Ensforge>
    >()

    const assignment = {} as Role.Assignment<"registry">
    expect(assignment.names).type.toBe<ReadonlyArray<Role.RegistryName>>()
  })
})

describe("Role helpers", () => {
  it("infers the data-last has from the piped bitmap", () => {
    expect(pipe(BigInt(1), Role.has("setText", "resolver"))).type.toBe<boolean>()
    expect(Role.has).type.not.toBeCallableWith(BigInt(1), "setText", "registry")
  })

  it("has an admin role only for roles that have one", () => {
    expect(Role.admin("setText")).type.toBe<"setTextAdmin">()
    expect(Role.admin).type.not.toBeCallableWith("wasReserved")
    expect(Role.admin).type.not.toBeCallableWith("setTextAdmin")
  })
})
