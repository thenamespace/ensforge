import { assert, describe, it } from "@effect/vitest"
import * as Roles from "@ensforge/contracts/Roles"
import { fullRoles, lastAdminRoles, roleBitmapOf, ungrantable, unrevokable } from "@ensforge/sdk/internal/role/bitmap"
import * as Result from "effect/Result"
import { maxUint256 } from "viem"

const { canTransferAdmin, renew, renewAdmin, setResolver, setResolverAdmin } = Roles.registry

// A count of `count` holders at a role's own nybble.
const counted = (role: bigint, count: bigint) => role * count

describe("role bitmaps", () => {
  it("reads role names from the target's table only (H1)", () => {
    const failure = (result: Result.Result<bigint, { readonly reason: { readonly _tag: string } }>) =>
      Result.isFailure(result) ? result.failure.reason._tag : undefined

    assert.strictEqual(failure(roleBitmapOf(["setAddr"] as never, "registry", {})), "InvalidRoles")
    assert.strictEqual(Result.getOrThrow(roleBitmapOf(["setAddr"], "resolver", {})), Roles.resolver.setAddr)
    assert.strictEqual(Result.getOrThrow(roleBitmapOf(["setResolver"], "registry", {})), setResolver)
    assert.strictEqual(Result.getOrThrow(roleBitmapOf(maxUint256, "registry", {})), maxUint256)
    assert.strictEqual(failure(roleBitmapOf(maxUint256 + BigInt(1), "registry", {})), "InvalidRoles")
    assert.strictEqual(failure(roleBitmapOf(BigInt(-1), "resolver", {})), "InvalidRoles")
  })

  it("finds the roles that already have 15 holders (W27)", () => {
    const counts = counted(setResolver, BigInt(15)) | counted(renew, BigInt(14))

    assert.strictEqual(fullRoles(setResolver | renew, counts), setResolver)
    assert.strictEqual(fullRoles(renew, counts), BigInt(0))
  })

  it("finds the admin roles whose last holder loses them, with no holder at the root (M:A24)", () => {
    const admins = setResolverAdmin | canTransferAdmin
    const here = counted(setResolverAdmin, BigInt(1)) | counted(canTransferAdmin, BigInt(2))

    assert.strictEqual(lastAdminRoles(admins, here, BigInt(0)), setResolverAdmin)
    assert.strictEqual(lastAdminRoles(admins, here, counted(setResolverAdmin, BigInt(1))), BigInt(0))
  })

  it("grants a role with its admin, and admin roles only at the root", () => {
    assert.strictEqual(ungrantable(setResolver | renew, setResolverAdmin, false), renew)
    assert.strictEqual(ungrantable(setResolverAdmin, setResolverAdmin, false), BigInt(0))
    assert.strictEqual(ungrantable(setResolverAdmin | setResolver, setResolverAdmin, true), setResolverAdmin)
    assert.strictEqual(ungrantable(setResolver, setResolver, false), setResolver)
  })

  it("revokes a role or an admin role with the admin role", () => {
    assert.strictEqual(unrevokable(setResolver | setResolverAdmin, setResolverAdmin), BigInt(0))
    assert.strictEqual(unrevokable(renew | renewAdmin, setResolverAdmin), renew | renewAdmin)
  })
})
