import { assert, describe, it } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { findExecution } from "@ensforge/sdk/internal/write/safeExecution"
import * as Option from "effect/Option"
import { encodeAbiParameters, encodeEventTopics, type Hex } from "viem"

const safeTxHash: Hex = "0x1111111111111111111111111111111111111111111111111111111111111111"
const executed: Hex = "0x2222222222222222222222222222222222222222222222222222222222222222"
const payment = encodeAbiParameters([{ type: "uint256" }], [0n])

describe("Safe executions", () => {
  it("finds a Safe v1.4 execution, which indexes the safeTxHash", () => {
    const [selector] = encodeEventTopics({ abi: Abis.safe.safe, eventName: "ExecutionSuccess" })

    const execution = findExecution(
      [{ topics: [selector, safeTxHash], data: payment, transactionHash: executed }],
      safeTxHash
    )

    assert.deepStrictEqual(execution, Option.some({ hash: executed, success: true }))
  })

  it("finds a failed Safe v1.3 execution, which logs the safeTxHash first in the data", () => {
    // v1.3's `ExecutionFailure(bytes32 txHash, uint256 payment)` indexes nothing: its topic is the event's alone.
    const [selector] = encodeEventTopics({ abi: Abis.safe.safe, eventName: "ExecutionFailure" })
    const data = encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [safeTxHash, 0n])

    const execution = findExecution([{ topics: [selector], data, transactionHash: executed }], safeTxHash)

    assert.deepStrictEqual(execution, Option.some({ hash: executed, success: false }))
  })

  it("ignores the executions of other Safe transactions", () => {
    const [selector] = encodeEventTopics({ abi: Abis.safe.safe, eventName: "ExecutionSuccess" })

    const execution = findExecution(
      [{ topics: [selector, executed], data: payment, transactionHash: executed }],
      safeTxHash
    )

    assert.isTrue(Option.isNone(execution))
  })
})
