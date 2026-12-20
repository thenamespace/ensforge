import { assert, describe, it } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { executeByOwnerCall, innerCalls } from "@ensforge/sdk/internal/hca/calls"
import * as Result from "effect/Result"
import { encodeFunctionData } from "viem"

const hca = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
const calls = [
  { to: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539", data: "0x", value: 3n },
  { to: "0x00000000000000000000000000000000000000AA", data: "0x12345678", value: 4n }
] as const

describe("HCA calls", () => {
  it("wraps calls in one executeByOwner call whose value is theirs, and reads them back", () => {
    const call = executeByOwnerCall(hca, calls)

    assert.strictEqual(call.to, hca)
    assert.strictEqual(call.value, 7n)
    assert.deepStrictEqual(Result.getOrThrow(innerCalls(call)), calls)
  })

  it("refuses a call that is not executeByOwner", () => {
    const revoke = {
      to: hca,
      data: encodeFunctionData({ abi: Abis.v2.standaloneSingleOwnerHca, functionName: "revokeSessions" }),
      value: 0n
    } as const

    const refusals = [innerCalls(revoke), innerCalls({ to: hca, data: "0x", value: 0n })]

    for (const refusal of refusals) {
      assert.isTrue(Result.isFailure(refusal))
      assert.strictEqual(Result.isFailure(refusal) ? refusal.failure.reason._tag : undefined, "InvalidArgument")
    }
  })
})
