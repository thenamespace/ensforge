import { assert, describe, it } from "@effect/vitest"
import { Roles } from "@ensforge/contracts"
import { Ensforge, type Plan, PlanError } from "@ensforge/sdk"
import { fromRevert } from "@ensforge/sdk/internal/errors/revert"
import { make as makeReader } from "@ensforge/sdk/internal/rpc/reader"
import { explain } from "@ensforge/sdk/internal/write/explain"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { mainnet } from "viem/chains"

const resolver = "0x00000000000000000000000000000000000000aa"
const account = "0x00000000000000000000000000000000000000bb"
const plan: Plan.Plan = {
  id: "p1",
  operation: "Records.set",
  chainId: 1,
  steps: [],
  calls: [],
  requirements: [],
  warnings: [],
  deploys: []
}
const reader = Result.getOrThrow(makeReader(Ensforge.make({ chain: mainnet }), {}, {}))
const revert = (errorName: string, args: ReadonlyArray<unknown>) =>
  fromRevert({ errorName, args }, { contract: resolver }, { operation: "Records.set" })

describe("Write revert explanations", () => {
  it.effect("try the write's own explainers first", () =>
    Effect.gen(function*() {
      const own = new PlanError.PlanError({ reason: new PlanError.PlanStale({}) })

      const explained = yield* explain(
        revert("OffchainLookup", [resolver, [], "0x", "0x00000000", "0x"]),
        plan,
        reader,
        {
          explainers: [() => Effect.succeed(Option.some(own))],
          contractKind: "resolver"
        }
      )

      assert.strictEqual(explained, own)
    }))

  it.effect("refuse a resolver write answered with an OffchainLookup, only for resolver writes", () =>
    Effect.gen(function*() {
      const lookup = revert("OffchainLookup", [resolver, [], "0x", "0x00000000", "0x"])

      const refused = yield* explain(lookup, plan, reader, { explainers: [], contractKind: "resolver" })
      const other = yield* explain(lookup, plan, reader, { explainers: [], contractKind: undefined })

      assert.deepInclude(refused, { _tag: "ResolverError", planId: "p1" })
      assert.deepInclude(refused.reason, { _tag: "ResolverOffchain", storage: "gateway" })
      assert.strictEqual(other, lookup)
    }))

  it.effect("name missing roles from the write's contract kind", () =>
    Effect.gen(function*() {
      const missing = revert("EACUnauthorizedAccountRoles", [0n, Roles.resolver.setText, account])

      const explained = yield* explain(missing, plan, reader, { explainers: [], contractKind: "resolver" })

      assert.deepInclude(explained.reason, { _tag: "MissingRoles", roleNames: ["setText"] })
    }))

  it.effect("leave an error that came from no revert as it is", () =>
    Effect.gen(function*() {
      const error = new PlanError.PlanError({ reason: new PlanError.PlanInvalid({}) })

      const explained = yield* explain(error, plan, reader, { explainers: [], contractKind: "resolver" })

      assert.strictEqual(explained, error)
    }))
})
