import type { Ensforge, Write } from "@ensforge/sdk"
import { Registry, Write as PromiseWrite } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const ens: Ensforge.Ensforge
declare const registry: Address

describe("Registry targets", () => {
  it("take exactly one of a name and a registry", () => {
    expect(Registry.get).type.toBeCallableWith(ens, { name: "nick.eth" })
    expect(Registry.get).type.toBeCallableWith(ens, { registry })
    expect(Registry.get).type.not.toBeCallableWith(ens, { name: "nick.eth", registry })
    expect(Registry.get).type.not.toBeCallableWith(ens, {})
    expect(Registry.setUri).type.toBeCallableWith({ registry, uri: "https://x" })
    expect(Registry.setUri).type.not.toBeCallableWith({ name: "nick.eth", registry, uri: "https://x" })
    expect(Registry.upgrade).type.toBeCallableWith({ name: "nick.eth" })
    expect(Registry.upgrade).type.not.toBeCallableWith({})
  })

  it("answers an Info, or null unless strict", () => {
    expect(Registry.get(ens, { registry })).type.toBe<Promise<Registry.Info | null>>()
    expect(Registry.get(ens, { registry, strict: true })).type.toBe<Promise<Registry.Info>>()
  })
})

describe("Registry.deploy", () => {
  it("grants registry roles only", () => {
    expect(Registry.deploy).type.toBeCallableWith({ grants: [{ account: registry, roles: ["registrar"] }] })
    expect(Registry.deploy).type.not.toBeCallableWith({ grants: [{ account: registry, roles: ["setText"] }] })
  })

  it("sends to the new registry's address", () => {
    expect(PromiseWrite.send(ens, Registry.deploy())).type.toBe<Promise<Write.Write.Result<Registry.deploy.Value>>>()
    expect<Registry.deploy.Value>().type.toBe<{ readonly registry: Address }>()
  })
})
