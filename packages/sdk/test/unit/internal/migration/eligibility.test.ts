import { assert, describe, it } from "@effect/vitest"
import { parentFirst, requireEligible } from "@ensforge/sdk/internal/migration/eligibility"
import type { Inspection } from "@ensforge/sdk/internal/migration/model"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import type * as Migration from "@ensforge/sdk/Migration"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

// What the eligibility rules read of an inspection: its status and depth. The ENSv1 data they never read stays empty.
const inspection = (
  name: string,
  status: Migration.Status["status"],
  blockers: ReadonlyArray<Migration.Blocker> = []
): Inspection => {
  const parts = partsOf(name)

  return {
    status: {
      name,
      status,
      route: null,
      blockers,
      owner: null,
      manager: null,
      fuses: null,
      expiry: null,
      reservationExpiry: null,
      resolver: { current: null, plan: "none" },
      after: { registry: null, subregistry: null, expiry: null, roles: [] }
    },
    loaded: {
      data: { parts, now: 0n, v1: undefined, v2: undefined, reachesV1: undefined },
      kind: "v1-wrapped",
      state: undefined as never,
      planned: {}
    },
    parts,
    node: parts.node,
    fuses: 0,
    locked: false,
    emancipated: false,
    holder: null,
    publicResolver: false,
    depth: name.split(".").length - 2,
    inGrace: false
  }
}

const failure = (inspections: ReadonlyArray<Inspection>, options: Parameters<typeof requireEligible>[1] = {}) =>
  Effect.flip(requireEligible(inspections, options))

describe("migration eligibility", () => {
  it("sorts parents before their children, keeping the given order within a depth", () => {
    const sorted = parentFirst([
      inspection("c.b.a.eth", "eligible"),
      inspection("b.a.eth", "eligible"),
      inspection("x.eth", "eligible"),
      inspection("a.eth", "eligible")
    ])

    assert.deepStrictEqual(Arr.map(sorted, (entry) => entry.status.name), ["x.eth", "a.eth", "b.a.eth", "c.b.a.eth"])
  })

  it.effect("lets a locked child through when its parent migrates in the same plan", () =>
    requireEligible([
      inspection("parent.eth", "eligible"),
      inspection("child.parent.eth", "blocked", ["parent-not-migrated"])
    ], {}))

  it.effect("refuses a locked child whose parent neither migrated nor migrates in the plan", () =>
    Effect.gen(function*() {
      const error = yield* failure([inspection("child.parent.eth", "blocked", ["parent-not-migrated"])])

      assert.strictEqual(error.reason._tag, "NotEligible")
      assert.deepStrictEqual(error.reason._tag === "NotEligible" ? error.reason.blockers : [], ["parent-not-migrated"])
      assert.strictEqual(error.ensName, "child.parent.eth")
      assert.strictEqual(error.shortMessage, "child.parent.eth cannot migrate: parent-not-migrated")
    }))

  it.effect("clears expired, and not-owner on an expired name, only when the plan renews", () =>
    Effect.gen(function*() {
      const expired = inspection("late.eth", "blocked", ["expired", "not-owner"])

      yield* requireEligible([expired], { renewing: true })
      const error = yield* failure([expired])

      assert.deepStrictEqual(
        error.reason._tag === "NotEligible" ? error.reason.blockers : [],
        ["expired", "not-owner"]
      )

      const notOwner = yield* failure([inspection("theirs.eth", "blocked", ["not-owner"])], { renewing: true })

      assert.deepStrictEqual(notOwner.reason._tag === "NotEligible" ? notOwner.reason.blockers : [], ["not-owner"])
    }))

  it.effect("refuses a migrated name unless resuming", () =>
    Effect.gen(function*() {
      const migrated = inspection("done.eth", "migrated")

      yield* requireEligible([migrated], { resume: true })
      const error = yield* failure([migrated])

      assert.strictEqual(error.code, "ALREADY_MIGRATED")
    }))

  it.effect("refuses a name that is not on ENSv1", () =>
    Effect.gen(function*() {
      const error = yield* failure([inspection("native.eth", "not-required")], { resume: true })

      assert.strictEqual(error.code, "NOT_ELIGIBLE")
      assert.deepStrictEqual(error.reason._tag === "NotEligible" ? error.reason.blockers : null, [])
    }))
})
