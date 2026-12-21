/// <reference types="vite/client" />
import { assert } from "@effect/vitest"
import type { Ensforge } from "@ensforge/sdk"
import { DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

/** What every example exports: its program, run with a client and a name (see `ai-docs/README.md`). */
interface Example {
  readonly program: (ens: Ensforge.Ensforge, name: string) => Promise<unknown>
}

const examples = import.meta.glob<Example>(["../src/**/[0-9]*.{ts,tsx}", "!../src/**/fixtures/**"], { eager: true })

// The fixture whose name an example reads, by the example's path under `src/`. The others read `records.v1`, a name
// with every common record set.
const fixtures: Readonly<Record<string, string>> = {}

DevnetTest.layer(Mainnet)("AI docs examples", (it) => {
  it.effect("finds the examples", () => Effect.sync(() => assert.isNotEmpty(Object.keys(examples))))

  // Each example runs on a snapshot that is reverted afterwards, so an example that writes leaves no trace.
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    for (const [file, example] of Object.entries(examples)) {
      const path = file.replace("../src/", "")

      it.effect(`runs ${path}`, () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Mainnet, "l1")
          const fixture = yield* l1.fixtures.byId(fixtures[path] ?? "records.v1")

          const result = yield* l1.use(() => example.program(DevnetClient.make(l1), fixture.name))

          assert.isDefined(result)
        }))
    }
  })
})
