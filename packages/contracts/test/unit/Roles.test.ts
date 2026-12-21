import { assert, describe, it } from "@effect/vitest"
import { Roles } from "@ensforge/contracts"
import { encodePacked, keccak256, stringToHex } from "viem"

const { adminRoles, allRoles } = Roles.enhancedAccessControl
const zero = BigInt(0)

// EnhancedAccessControl packs each role into one nybble of the low 128 bits and its admin role into the same nybble
// of the high 128 bits.
describe.each(
  [
    ["registry", Roles.registry],
    ["resolver", Roles.resolver]
  ] as const
)("Roles.%s", (_, roles) => {
  const entries: Array<readonly [string, bigint]> = Object.entries(roles)

  it("gives each role one nybble-aligned bit inside allRoles", () => {
    for (const [name, role] of entries) {
      assert.strictEqual(role & (role - BigInt(1)), zero, `${name} is not a single bit`)
      assert.strictEqual((role.toString(2).length - 1) % 4, 0, `${name} is not nybble-aligned`)
      assert.strictEqual(role & allRoles, role, `${name} is outside allRoles`)
    }
  })

  it("gives each role its own bit", () => {
    assert.strictEqual(new Set(entries.map(([, role]) => role)).size, entries.length)
  })

  it("puts each admin role 128 bits above its role, and only admin roles in adminRoles", () => {
    for (const [name, role] of entries) {
      if (!name.endsWith("Admin")) {
        assert.strictEqual(role & adminRoles, zero, `${name} is in the admin half`)
        continue
      }
      assert.strictEqual(role, (roles as { readonly [name: string]: bigint })[name.slice(0, -5)]! << BigInt(128), name)
    }
  })
})

describe("Roles.registryBitmaps", () => {
  it("grants a new .eth owner control of the resolver, subregistry and transfers", () => {
    assert.strictEqual(
      Roles.registryBitmaps.registration,
      Roles.registry.setSubregistry | Roles.registry.setSubregistryAdmin | Roles.registry.setResolver
        | Roles.registry.setResolverAdmin | Roles.registry.canTransferAdmin
    )
  })

  it("leaves renew and upgrade out of the unemancipated roles", () => {
    for (const role of [Roles.registry.renew, Roles.registry.renewAdmin, Roles.registry.upgrade]) {
      assert.strictEqual(Roles.registryBitmaps.unemancipated & role, zero)
    }
  })
})

describe("Roles.resolverResource", () => {
  it.each([
    [{ text: "url" }, keccak256(stringToHex("url"))],
    [{ data: "key" }, keccak256(stringToHex("key"))],
    [{ address: BigInt(60) }, keccak256(encodePacked(["uint256"], [BigInt(60)]))],
    [{ abi: BigInt(1) }, keccak256(encodePacked(["uint256"], [BigInt(1)]))],
    [{ interface: "0x01ffc9a7" as const }, keccak256(encodePacked(["bytes4"], ["0x01ffc9a7"]))]
  ])("maps %o to the hash PermissionedResolver checks", (record, hash) => {
    assert.strictEqual(Roles.resolverResource(record), BigInt(hash))
  })
})
