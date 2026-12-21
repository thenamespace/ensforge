import { assert } from "@effect/vitest"
import { AgentRegistration, Records, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

const registry = { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" } as const
// A registry on Solana (ERC-7930 chain type 2): a valid key ensforge does not read.
const solanaKey =
  "agent-registration[0x000100020101200000000000000000000000000000000000000000000000000000000000000001][7]"

DevnetTest.layer(Indexed)("AgentRegistration.get against bigname", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "lists the EVM agents a name attests, from the keys bigname indexed and the values on chain",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.bob)
          const { name } = yield* l1.fixtures.byId("records.v2")

          const registrations = yield* Effect.gen(function*() {
            yield* Write.send(AgentRegistration.add({ name, registry, agentId: "167", value: "agent" }))
            yield* Write.send(AgentRegistration.add({ name, registry, agentId: "168" }))
            yield* Write.send(AgentRegistration.remove({ name, registry, agentId: "168" }))
            yield* Write.send(Records.set({ name, texts: { [solanaKey]: "1" } }))
            yield* bigname.waitForIndexed()

            return yield* AgentRegistration.get({ name })
          }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(registrations, [{
            registry,
            agentId: "167",
            key: AgentRegistration.toKeyUnsafe({ registry, agentId: "167" }),
            value: "agent"
          }])
        }),
      { meta: { cases: ["K45"] } }
    )
  })
})
