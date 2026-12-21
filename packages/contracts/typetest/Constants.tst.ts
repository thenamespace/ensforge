import { type Abis, type Fuses, InterfaceIds, type Roles } from "@ensforge/contracts"
import { describe, expect, it } from "tstyche"
import type { ContractFunctionName } from "viem"

describe("InterfaceIds", () => {
  it("keeps each ID as its literal, so it fits viem's bytes4 arguments", () => {
    expect(InterfaceIds.resolver.permissionedResolver).type.toBe<"0x8c2427cc">()
    expect(InterfaceIds.resolverProfiles.text).type.toBe<"0x59d1d43c">()
  })
})

describe("Roles", () => {
  it("names roles by key", () => {
    expect<Roles.RegistryRole>().type.toBeAssignableFrom<"setResolver">()
    expect<Roles.ResolverRole>().type.not.toBeAssignableFrom<"setResolver">()
  })
})

describe("Fuses", () => {
  it("is the union of the fuse values", () => {
    expect<Fuses.Fuse>().type.toBeAssignableFrom<0x10000>()
    expect<Fuses.Fuse>().type.not.toBeAssignableFrom<3>()
  })
})

describe("Abis", () => {
  it("keeps ABIs as const, so viem infers function names", () => {
    expect<ContractFunctionName<typeof Abis.v1.ensRegistry>>().type.toBeAssignableFrom<"owner">()
    expect<ContractFunctionName<typeof Abis.v1.ensRegistry>>().type.not.toBeAssignableFrom<"text">()
  })
})
