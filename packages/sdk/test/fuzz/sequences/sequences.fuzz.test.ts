import { assert } from "@effect/vitest"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"

import { Mainnet } from "../../devnet/index.ts"
import { maxLength, runs, seed, timeoutFor } from "../budget.ts"
import { Command } from "../commands/index.ts"
import type { Tally } from "../model/command.ts"
import { save } from "../model/corpus.ts"
import { runSequence } from "../model/run.ts"

DevnetTest.layer(Mainnet)("random write sequences", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      `agree with the model and keep every invariant (seed ${seed})`,
      () =>
        Effect.gen(function*() {
          const tally: Tally = new Map()

          const result = yield* Arbitrary.checkEffect(
            Arbitrary.array(Arbitrary.schema(Command), { minLength: 1, maxLength }),
            (commands) => Effect.as(runSequence(tally, commands), true),
            { seed, runs, size: maxLength, maxShrinks: 100 }
          )

          // What the run exercised: each write's outcomes.
          console.info(
            [...tally].sort(([a], [b]) => a.localeCompare(b)).map(([key, count]) => `${key}: ${count}`).join("\n")
          )
          if (result._tag === "Falsified") {
            const failure = result.failure._tag === "PropertyError" ? result.failure.error.message : "returned false"
            const file = save({ seed, failure, commands: result.shrunkInput })
            assert.fail(
              `${failure}\nShrunk from ${result.initialInput.length} to ${result.shrunkInput.length} commands in ${result.shrinks} shrinks: corpus/${file}`
            )
          }
          assert.strictEqual(result._tag, "Passed", Arbitrary.formatCheckFailure(result))
        }),
      // Shrinking replays sequences too.
      timeoutFor(runs * maxLength * 3, 1_500)
    )
  })
})
