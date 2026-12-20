import { assert } from "@effect/vitest"
import { Hca, HcaSession, Name, Records, Registration, Write } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { passingWaits, registrant } from "../registration/registration.test-utils.ts"
import { intentExecutor } from "./rhinestone.test-utils.ts"

const name = "hca-session-records.eth"

DevnetTest.layer(Mainnet)("Session executions through the intent executor on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    // What `HcaExecutor.rhinestone` hands Rhinestone, filled as its orchestrator would: the HCA's validator checks
    // the session's approval and terms on every intent, and the owner signs nothing for it.
    it.effect(
      "writes records with a session key through Hca.route, without the owner signing",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const executor = intentExecutor(l1, { sessionKey: accounts.bob })

          const result = yield* Effect.gen(function*() {
            yield* passingWaits((onStep) =>
              Write.send(Registration.register({ names: name, duration: Registration.years(1), resolver: "owned" }), {
                via: Hca.route(),
                onStep
              })
            )
            const { resolver } = yield* Name.get({ name })
            const now = yield* ChainClock.now(Mainnet)
            const session = yield* HcaSession.authorize({
              sessionKey: accounts.bob.address,
              validUntil: Number(now) + 3600,
              ...(resolver === null ? {} : { resolver })
            })
            const nonceBefore = yield* l1.use((client) => client.getTransactionCount({ address: signer.address }))

            const sent = yield* Write.send(Records.set({ name, texts: { url: "https://session.example" } }), {
              via: Hca.route({ executors: [executor], session })
            })
            const nonceAfter = yield* l1.use((client) => client.getTransactionCount({ address: signer.address }))
            const records = yield* Records.get({ name, texts: ["url"] })

            return { sent, url: records.texts.url, ownerSent: nonceAfter - nonceBefore }
          }).pipe(Effect.provide(layer))

          assert.strictEqual(result.url, "https://session.example")
          assert.strictEqual(result.ownerSent, 0)
          assert.lengthOf(result.sent.hashes, 1)
        }),
      { meta: { cases: ["M:D9"] } }
    )
  })
})
