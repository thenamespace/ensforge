import { assert } from "@effect/vitest"
import { AgentRegistration, Records, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "./writes.test-utils.ts"

const registry = { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" } as const

DevnetTest.layer(Mainnet, { isolate: true })("AgentRegistration on the Mainnet devnet", (it) => {
  it.effect.each(
    [
      ["an ENSv1 PublicResolver", "records.v1", accounts.alice],
      ["a PermissionedResolver", "records.v2", accounts.bob]
    ] as const
  )(
    "attests an agent on %s, verifies it, and withdraws it",
    ([, id, holder]) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(holder)
        const { name } = yield* l1.fixtures.byId(id)
        const agent = { name, registry, agentId: BigInt(167) }

        const { added, other, value, removed } = yield* Effect.gen(function*() {
          yield* Write.send(AgentRegistration.add(agent))
          const added = yield* AgentRegistration.verify(agent)
          const other = yield* AgentRegistration.verify({ ...agent, agentId: "168" })
          const value = yield* Records.getText({ name, key: AgentRegistration.toKeyUnsafe(agent) })
          yield* Write.send(AgentRegistration.remove(agent))
          const removed = yield* AgentRegistration.verify(agent)

          return { added, other, value, removed }
        }).pipe(Effect.provide(layer))

        assert.isTrue(added)
        assert.isFalse(other)
        assert.strictEqual(value, "1")
        assert.isFalse(removed)
      }),
    { meta: { cases: ["K45"] } }
  )

  it.effect("refuses an agent id with brackets before signing", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(accounts.bob)
      const { name } = yield* l1.fixtures.byId("records.v2")

      const error = yield* Effect.flip(Write.prepare(AgentRegistration.add({ name, registry, agentId: "1]" })))
        .pipe(Effect.provide(layer))

      assert.deepInclude(error, { _tag: "InputError", operation: "AgentRegistration.add", ensName: name })
      assert.strictEqual(error.reason._tag, "InvalidArgument")
    }))
})
