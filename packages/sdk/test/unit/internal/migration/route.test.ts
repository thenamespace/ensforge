import { assert, describe, it } from "@effect/vitest"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import {
  childExpiry,
  isEmancipatedChild,
  lockedFuseRoles,
  ownerRoles,
  routeOf
} from "@ensforge/sdk/internal/migration/route"
import { maxUint64 } from "viem"

const {
  cannotBurnFuses,
  cannotSetResolver,
  cannotTransfer,
  cannotUnwrap,
  canExtendExpiry,
  isDotEth,
  parentCannotControl
} = Fuses.nameWrapper
const locked = cannotUnwrap | parentCannotControl

describe("migration route", () => {
  it("matches LibMigration.isEmancipatedChild for every 17-bit fuse value", () => {
    for (let fuses = 0; fuses < 2 ** 17; fuses++) {
      const solidity = (fuses & (isDotEth | parentCannotControl)) === parentCannotControl

      assert.strictEqual(isEmancipatedChild(fuses), solidity, `fuses ${fuses}`)
    }
  })

  it("routes .eth second-level names by wrapping and cannotUnwrap", () => {
    assert.strictEqual(routeOf("v1-unwrapped", true, 0), "unwrapped")
    assert.strictEqual(routeOf("v1-wrapped", true, isDotEth | parentCannotControl), "wrapped-unlocked")
    assert.strictEqual(routeOf("v1-wrapped", true, isDotEth | locked), "wrapped-locked")
    assert.strictEqual(routeOf("v1-wrapped", true, isDotEth | locked | cannotTransfer), "wrapped-locked")
  })

  it("routes locked and emancipated wrapped children on their own, and no other subname", () => {
    assert.strictEqual(routeOf("v1-wrapped", false, locked), "locked-child")
    assert.strictEqual(routeOf("v1-wrapped", false, parentCannotControl), "locked-child")
    assert.strictEqual(routeOf("v1-wrapped", false, parentCannotControl | canExtendExpiry), "locked-child")
    assert.isNull(routeOf("v1-wrapped", false, 0))
    assert.isNull(routeOf("v1-wrapped", false, cannotSetResolver))
    assert.isNull(routeOf("v1-unwrapped", false, parentCannotControl))
  })

  it("derives a locked name's token roles from its fuses", () => {
    const { canTransferAdmin, setResolver, setResolverAdmin } = Roles.registry
    const cases: ReadonlyArray<readonly [number, bigint]> = [
      [locked, setResolver | setResolverAdmin | canTransferAdmin],
      [locked | cannotSetResolver, canTransferAdmin],
      [locked | cannotBurnFuses, setResolver | canTransferAdmin],
      [locked | cannotTransfer, setResolver | setResolverAdmin],
      [locked | cannotSetResolver | cannotBurnFuses | cannotTransfer, 0n]
    ]

    for (const [fuses, roles] of cases) {
      assert.strictEqual(lockedFuseRoles(fuses), roles, `fuses ${fuses}`)
      assert.strictEqual(ownerRoles("locked-child", fuses), roles)
    }
  })

  it("gives unlocked names and detached children the registration roles", () => {
    assert.strictEqual(ownerRoles("wrapped-unlocked", 0), Roles.registryBitmaps.registration)
    assert.strictEqual(ownerRoles("locked-child", parentCannotControl), Roles.registryBitmaps.registration)
  })

  it("gives a child that may extend its expiry uint64.max, else its NameWrapper expiry", () => {
    assert.strictEqual(childExpiry(locked | canExtendExpiry, 1_900_000_000n), maxUint64)
    assert.strictEqual(childExpiry(locked, 1_900_000_000n), 1_900_000_000n)
  })
})
