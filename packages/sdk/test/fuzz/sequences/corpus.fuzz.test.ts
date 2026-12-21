import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"

import { timeoutFor } from "../budget.ts"
import { load } from "../model/corpus.ts"
import { runSequence } from "../model/run.ts"

// Every sequence a run once shrank to, replayed as a regression test.
DevnetTest.layer(Mainnet, { isolate: true })("corpus", (it) => {
  for (const [file, entry] of load()) {
    it.effect(
      `${file}: ${entry.failure.split("\n")[0]}`,
      () => runSequence(new Map(), entry.commands),
      timeoutFor(entry.commands.length, 5_000)
    )
  }
})
