import { assert, describe, it } from "@effect/vitest"
import { AgentRegistration } from "@ensforge/sdk"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

const registry = { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" } as const
// ENSIP-25's example: agent 167 of the ERC-8004 registry on Ethereum.
const ensipKey = "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]"

describe("AgentRegistration", () => {
  it("builds and reads ENSIP-25's example key", { meta: { cases: ["K45"] } }, () => {
    assert.strictEqual(AgentRegistration.toKeyUnsafe({ registry, agentId: BigInt(167) }), ensipKey)
    assert.strictEqual(AgentRegistration.toKeyUnsafe({ registry, agentId: "167" }), ensipKey)
    assert.deepStrictEqual(AgentRegistration.fromKey(ensipKey), Option.some({ registry, agentId: "167" }))
  })

  it("refuses agent ids ENSIP-25 forbids and registries it cannot encode", { meta: { cases: ["K45"] } }, () => {
    const cases = [
      [{ registry, agentId: "" }, "InvalidArgument"],
      [{ registry, agentId: "1]" }, "InvalidArgument"],
      [{ registry, agentId: "[1" }, "InvalidArgument"],
      [{ registry: { chainId: 0, address: registry.address }, agentId: "1" }, "InvalidInteropAddress"],
      [{ registry: { chainId: 1, address: "0x8004" }, agentId: "1" }, "InvalidInteropAddress"]
    ] as const
    for (const [agent, tag] of cases) {
      const key = AgentRegistration.toKey(agent)

      assert.strictEqual(Result.isFailure(key) ? key.failure.reason._tag : undefined, tag, JSON.stringify(agent))
    }
  })

  it("reads no agent from other keys or registries it cannot read", { meta: { cases: ["K45"] } }, () => {
    const cases = [
      "com.twitter",
      "",
      "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432]",
      "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][]",
      "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][1][2]",
      "agent-registration[0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432][1]trailing",
      "agent-registration[8004a169fb4a3325136eb29fa0ceb6d2e539a432][1]",
      "agent-registration[0xdeadbeef][1]",
      // An EVM registry without a chain, and one on Solana.
      "agent-registration[0x000100000014d8da6bf26964af9d7eed9e03e53415d37aa96045][1]",
      "agent-registration[0x000100020101200000000000000000000000000000000000000000000000000000000000000001][1]"
    ]
    for (const key of cases) assert.isTrue(Option.isNone(AgentRegistration.fromKey(key)), key)
  })
})
