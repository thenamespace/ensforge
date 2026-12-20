import { DevnetTest } from "devnet/vitest/effect"

import { Mainnet } from "../../devnet/index.ts"
import { timeoutFor } from "../budget.ts"
import { load } from "../model/corpus.ts"
import { runSequence } from "../model/run.ts"

// Every sequence a run once shrank to, replayed as a regression test.
DevnetTest.layer(Mainnet)("corpus", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    for (const [file, entry] of load()) {
      it.effect(
        `${file}: ${entry.failure.split("\n")[0]}`,
        () => runSequence(new Map(), entry.commands),
        timeoutFor(entry.commands.length, 5_000)
      )
    }
  })
})
