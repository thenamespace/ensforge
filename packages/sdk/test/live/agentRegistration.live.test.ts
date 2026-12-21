import { assert, layer } from "@effect/vitest"
import { AgentRegistration, Indexer, Records, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import { label, liveClient, register } from "./live.test-utils.ts"

// ERC-8004's identity registry address, on Sepolia: ENSIP-25 needs only a registry and an id, not a live entry.
const registry = { chainId: 11155111, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" } as const

layer(liveClient("agentRegistration"), { excludeTestServices: true })("AgentRegistration on Sepolia", (it) => {
  const name = `${label("agentRegistration", "agent")}.eth`
  const agent = { name, registry, agentId: 167n }

  it.effect("attests an agent on a fresh name, verifies it, and lists it once the indexer has the record", () =>
    Effect.gen(function*() {
      yield* register("agentRegistration", { names: name })

      const { receipts } = yield* Write.send(AgentRegistration.add(agent))
      const verified = yield* AgentRegistration.verify(agent)
      const other = yield* AgentRegistration.verify({ ...agent, agentId: "168" })
      const value = yield* Records.getText({ name, key: AgentRegistration.toKeyUnsafe(agent) })
      yield* Indexer.waitForBlock({ blockNumber: receipts.at(-1)!.blockNumber })
      const listed = yield* AgentRegistration.get({ name })

      assert.isTrue(verified)
      assert.isFalse(other)
      assert.strictEqual(value, "1")
      assert.deepStrictEqual(listed, [{
        registry,
        agentId: "167",
        key: AgentRegistration.toKeyUnsafe(agent),
        value: "1"
      }])
    }))

  it.effect("withdraws the attestation", () =>
    Effect.gen(function*() {
      yield* Write.send(AgentRegistration.remove(agent))
      const verified = yield* AgentRegistration.verify(agent)

      assert.isFalse(verified)
    }))

  it.effect("reads back the agent its key names", () =>
    Effect.sync(() => {
      const key = Result.getOrThrow(AgentRegistration.toKey(agent))

      assert.strictEqual(key, "agent-registration[0x0001000003aa36a7148004a169fb4a3325136eb29fa0ceb6d2e539a432][167]")
      assert.deepStrictEqual(AgentRegistration.fromKey(key), Option.some({ registry, agentId: "167" }))
    }))
})
