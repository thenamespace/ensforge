import { assert, describe, it } from "@effect/vitest"
import * as Fuses from "@ensforge/contracts/Fuses"
import { blockersOf, type Facts, isWrapperOutOfSync } from "@ensforge/sdk/internal/migration/blockers"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import type { NameData } from "@ensforge/sdk/internal/name/read"
import { type Address, zeroAddress } from "viem"

const nameWrapper = "0x00000000000000000000000000000000000000f1"
const someone = "0x00000000000000000000000000000000000000a1"

const eligible: Facts = {
  route: "wrapped-unlocked",
  encodedLabel: false,
  status: "registered",
  fuses: 0,
  wrapperOutOfSync: false,
  authorized: true,
  approved: null,
  parent: undefined,
  reserved: true,
  renewable: true,
  lockedResolver: false
}

describe("migration blockers", () => {
  it("names nothing for an eligible name", () => {
    assert.deepStrictEqual(blockersOf(eligible), [])
  })

  it("names each blocker from its fact", () => {
    const cases: ReadonlyArray<readonly [Partial<Facts>, ReadonlyArray<string>]> = [
      [{ status: "expired", renewable: false }, ["expired"]],
      [{ reserved: false }, ["not-reserved"]],
      [{ authorized: false }, ["not-owner"]],
      [{ fuses: Fuses.nameWrapper.cannotTransfer }, ["cannot-transfer"]],
      [{ fuses: Fuses.nameWrapper.cannotApprove, approved: someone }, ["frozen-approval"]],
      [{ fuses: Fuses.nameWrapper.cannotApprove }, []],
      [{ route: "locked-child", parent: "missing", reserved: false }, ["parent-not-migrated"]],
      [{ route: "locked-child", parent: "uncertified", reserved: false }, ["uncertified-parent-registry"]],
      [{ route: "locked-child", parent: "certified", reserved: false }, []],
      [{ route: null, reserved: false }, ["unlocked-child"]],
      [{ lockedResolver: true }, ["locked-resolver"]],
      [{ encodedLabel: true }, ["unknown-label"]],
      [{ wrapperOutOfSync: true }, ["wrapper-out-of-sync"]],
      [{ authorized: undefined }, []]
    ]

    for (const [facts, blockers] of cases) {
      assert.deepStrictEqual(blockersOf({ ...eligible, ...facts }), blockers, JSON.stringify(facts))
    }
  })

  it("drops not-reserved late in grace while ETHRenewerV1 can still renew the name", () => {
    const lapsed = { ...eligible, status: "grace", reserved: false } as const

    assert.deepStrictEqual(blockersOf({ ...lapsed, renewable: true }), ["expired"])
    assert.deepStrictEqual(blockersOf({ ...lapsed, renewable: false }), ["expired", "not-reserved"])
    assert.deepStrictEqual(blockersOf({ ...eligible, reserved: false, renewable: true }), ["not-reserved"])
  })

  it("detects a wrapped name renewed without the NameWrapper being told, once the NameWrapper stops moving it", () => {
    const data = (wrapperExpiry: bigint, registrarExpiry: bigint, owner: Address = zeroAddress): NameData => ({
      parts: partsOf("desynced.eth"),
      now: 2_000n,
      v1: {
        registry: zeroAddress,
        registryOwner: nameWrapper,
        resolver: zeroAddress,
        ttl: 0n,
        wrapper: { owner, fuses: 0, expiry: wrapperExpiry },
        registrar: { registrant: nameWrapper, expiry: registrarExpiry, gracePeriod: 500n }
      },
      v2: undefined,
      reachesV1: undefined
    })

    assert.isTrue(isWrapperOutOfSync(data(1_000n, 3_000n), nameWrapper))
    assert.isFalse(isWrapperOutOfSync(data(3_500n, 3_000n), nameWrapper))
    assert.isFalse(isWrapperOutOfSync(data(1_000n, 1_500n), nameWrapper))
    // Within its old grace period the NameWrapper still reports the owner but refuses the transfer.
    assert.isTrue(isWrapperOutOfSync(data(2_300n, 3_000n, someone), nameWrapper))
    assert.isFalse(isWrapperOutOfSync(data(2_600n, 3_000n, someone), nameWrapper))
  })
})
