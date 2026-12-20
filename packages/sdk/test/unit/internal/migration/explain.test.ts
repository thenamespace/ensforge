import { assert, describe, it } from "@effect/vitest"
import { NameError } from "@ensforge/sdk"
import { explainer } from "@ensforge/sdk/internal/migration/explain"
import { make as makePlan } from "@ensforge/sdk/internal/plan/plan"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { bytesToHex, hexToBigInt, namehash } from "viem"
import { packetToBytes } from "viem/ens"

const plan = makePlan({
  operation: "Migration.migrate",
  chainId: 1,
  steps: [],
  touches: { names: ["parent.eth", "child.parent.eth"], addresses: [] }
})

const explained = (errorName: string, args: ReadonlyArray<unknown>) =>
  Effect.map(
    explainer({
      revert: { errorName, args },
      plan,
      // The explainer reads nothing: the plan's names say which name a revert is about.
      reader: undefined as never,
      sender: undefined,
      context: { operation: "Migration.migrate" },
      error: new NameError.NameError({ reason: new NameError.NameNotLocked({}), operation: "Migration.migrate" })
    }),
    Option.map((error) => ({ tag: error.reason._tag, name: error.ensName }))
  )

describe("migration revert explanations", () => {
  it.effect("names the name a locked-only controller refused", () =>
    Effect.gen(function*() {
      const result = yield* explained("NameNotLocked", [hexToBigInt(namehash("child.parent.eth"))])

      assert.deepStrictEqual(result, Option.some({ tag: "NotLocked", name: "child.parent.eth" }))
    }))

  it.effect("says which child waits for a parent that has not migrated", () =>
    Effect.gen(function*() {
      const result = yield* explained("ParentNotMigrated", [bytesToHex(packetToBytes("parent.eth"))])

      assert.deepStrictEqual(result, Option.some({ tag: "NotEligible", name: "child.parent.eth" }))
    }))

  it.effect("leaves other reverts and unknown names to the revert map", () =>
    Effect.gen(function*() {
      const other = yield* explained("NameIsLocked", [hexToBigInt(namehash("parent.eth"))])
      const unknown = yield* explained("NameNotLocked", [hexToBigInt(namehash("other.eth"))])

      assert.isTrue(Option.isNone(other))
      assert.isTrue(Option.isNone(unknown))
    }))
})
