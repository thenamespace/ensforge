import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { readTargets, strykerConfig } from "../../mutation/targets.ts"

// A workspace whose packages hold the given files, each `packages/<package>/<file>`.
const workspace = Effect.fnUntraced(function*(files: Record<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "mutation-" })

  for (const [file, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, "packages", file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, "packages", file), content)
  }

  return root
})

const target = (mutate: string, tests: string, threshold = 80) => ({ mutate: [mutate], tests: [tests], threshold })

describe("readTargets", () => {
  it.effect("reads every package's targets with paths from the repository root", () =>
    Effect.gen(function*() {
      const root = yield* workspace({
        "sdk/mutation/targets.json": JSON.stringify({ codecs: target("src/internal/*.ts", "test/unit/*.test.ts", 85) }),
        "sdk/src/internal/codec.ts": "",
        "sdk/test/unit/Codec.test.ts": ""
      })

      const targets = yield* readTargets(root)

      assert.deepStrictEqual(targets, [{
        name: "codecs",
        mutate: ["packages/sdk/src/internal/*.ts"],
        tests: ["packages/sdk/test/unit/*.test.ts"],
        threshold: 85
      }])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))

  it.effect("fails on a name two packages define and on a pattern that matches no file", () =>
    Effect.gen(function*() {
      const root = yield* workspace({
        "react/mutation/targets.json": JSON.stringify({ atoms: target("src/a.ts", "test/a.test.ts") }),
        "react/src/a.ts": "",
        "react/test/a.test.ts": "",
        "sdk/mutation/targets.json": JSON.stringify({ atoms: target("src/a.ts", "test/missing/*.test.ts") }),
        "sdk/src/a.ts": ""
      })

      const error = yield* Effect.flip(readTargets(root))

      assert.deepStrictEqual(error._tag === "CheckFailed" ? error.problems : error._tag, [
        "packages/sdk/mutation/targets.json: atoms is defined twice",
        "packages/sdk/mutation/targets.json: atoms: packages/sdk/test/missing/*.test.ts matches no file"
      ])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)))
})

describe("strykerConfig", () => {
  it("breaks below the target's threshold and keeps each target's reports and sandboxes apart", () => {
    const config = strykerConfig(
      { testRunner: "vitest", concurrency: 4 },
      { name: "codecs", mutate: ["packages/sdk/src/a.ts"], tests: ["packages/sdk/test/a.test.ts"], threshold: 85 },
      { dryRun: true, concurrency: 2 }
    )

    assert.deepStrictEqual(config, {
      testRunner: "vitest",
      concurrency: 2,
      mutate: ["packages/sdk/src/a.ts"],
      testFiles: ["packages/sdk/test/a.test.ts"],
      thresholds: { high: 100, low: 85, break: 85 },
      htmlReporter: { fileName: "reports/mutation/codecs/index.html" },
      jsonReporter: { fileName: "reports/mutation/codecs/mutation.json" },
      tempDirName: ".stryker-tmp/codecs",
      dryRunOnly: true
    })
  })
})
