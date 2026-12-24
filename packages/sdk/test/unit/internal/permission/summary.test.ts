import { assert, describe, it } from "@effect/vitest"
import * as AuthorizationError from "@ensforge/sdk/AuthorizationError"
import type { RegistryState } from "@ensforge/sdk/internal/name/state"
import { explainDenied } from "@ensforge/sdk/internal/permission/check"
import type { Check } from "@ensforge/sdk/internal/permission/evaluate"
import { asWritten, selectionOperations, toCheck, toOperation } from "@ensforge/sdk/internal/permission/summary"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Address } from "viem"

const contract: Address = "0x0000000000000000000000000000000000000003"
const context = { operation: "Permission.check", chainId: 1, account: contract }

describe("Permission.check answers", () => {
  it("gives a denied check the error a refused write fails with (D10.4)", () => {
    const denials: ReadonlyArray<Check> = [
      { _tag: "Denied", contract, reason: new AuthorizationError.NotOwner({ owner: contract }) },
      {
        _tag: "Denied",
        contract,
        reason: new AuthorizationError.MissingRoles({ roles: 16n, roleNames: ["setText"], resource: 7n })
      },
      { _tag: "Denied", contract, reason: new AuthorizationError.FuseBurned({ detail: "cannotSetTtl is burned" }) }
    ]

    for (const denied of denials) {
      const answer = toCheck(denied, context)
      const refusal = Option.getOrThrow(explainDenied([denied], context))

      assert.strictEqual(answer.allowed, false)
      assert.deepStrictEqual(answer.allowed === false ? answer.error?.reason : undefined, refusal.reason)
    }
  })

  it("names the roles and the resource a denied role check misses", () => {
    const answer = toCheck({
      _tag: "Denied",
      contract,
      reason: new AuthorizationError.MissingRoles({ roles: 16n, roleNames: ["setText"], resource: 7n })
    }, context)

    assert.deepInclude(answer, { allowed: false, contract, resource: 7n, missing: ["setText"] })
  })

  it("answers false without an error when the change cannot happen for another reason, and null when unknown", () => {
    const unsupported = toCheck({ _tag: "Unsupported", detail: "the name is expired" }, context)
    const unknown = toCheck({ _tag: "Unknown", contract }, context)

    assert.deepInclude(unsupported, { allowed: false, error: null, detail: "the name is expired" })
    assert.deepInclude(unknown, { allowed: null, contract })
  })
})

describe("Permission.check on a name resolution does not reach", () => {
  it("refuses its resolver and records, as the writes do, and keeps its control", () => {
    const state = { status: "registered", reachable: false } as RegistryState
    const allowed: Check = { _tag: "Allowed", authority: "owner", contract }

    assert.strictEqual(asWritten(state, "setResolver", allowed)._tag, "Unsupported")
    assert.strictEqual(asWritten(state, { record: "text", key: "url" }, allowed)._tag, "Unsupported")
    assert.strictEqual(asWritten(state, "transfer", allowed), allowed)
    assert.strictEqual(asWritten({ ...state, reachable: true }, "setResolver", allowed), allowed)
  })
})

describe("Permission.check operations", () => {
  it.effect("refuses an unknown operation and an interface ID that is not 4 bytes", () =>
    Effect.gen(function*() {
      const operation = yield* Effect.flip(toOperation("burnEverything" as never, context))
      const interfaceId = yield* Effect.flip(toOperation({ record: "interface", interfaceId: "0x1234" }, context))

      assert.deepInclude(operation.reason, { _tag: "InvalidArgument", argument: "operation" })
      assert.deepInclude(interfaceId.reason, { _tag: "InvalidArgument", argument: "interfaceId" })
    }))

  it.effect("takes coins by symbol or coin type, and checks a JSON ABI by default", () =>
    Effect.gen(function*() {
      const symbol = yield* toOperation({ record: "address", coin: "btc" }, context)
      const coinType = yield* toOperation({ record: "address", coin: 60n }, context)
      const abi = yield* toOperation({ record: "abi" }, context)
      const unknown = yield* Effect.flip(toOperation({ record: "address", coin: "not-a-coin" }, context))

      assert.deepStrictEqual(symbol, { record: "address", coinType: 0n })
      assert.deepStrictEqual(coinType, { record: "address", coinType: 60n })
      assert.deepStrictEqual(abi, { record: "abi", contentType: 1n })
      assert.strictEqual(unknown.reason._tag, "InvalidCoinType")
    }))

  it.effect("answers each address of a selection for its own coin, whatever their order", () =>
    Effect.gen(function*() {
      const operations = yield* selectionOperations({ addresses: ["base", 60n, "btc"] }, context)

      assert.deepStrictEqual(operations, [
        ["addresses", "base", { record: "address", coinType: 2147492101n }],
        ["addresses", "60", { record: "address", coinType: 60n }],
        ["addresses", "btc", { record: "address", coinType: 0n }]
      ])
    }))
})
