import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"

import { moduleExports, parityProblems } from "../commands/apiParity.ts"

describe("parityProblems", () => {
  it("reports names one API lacks, names of a different kind, and allowlist entries nothing needs", () => {
    const problems = parityProblems(
      [
        {
          module: "Records",
          promise: new Map([["get", "value"], ["Selection", "type"], ["SignalOption", "type"], ["Options", "type"]]),
          effect: new Map([["get", "value"], ["Selection", "value"], ["layer", "value"]])
        },
        { module: "Name", promise: new Map([["get", "value"]]), effect: new Map([["get", "value"]]) },
        { module: "Wagmi", promise: new Map(), effect: undefined }
      ],
      { "*.SignalOption": "signals", "Records.layer": "a layer", "Name.parse": "gone" }
    )

    assert.deepStrictEqual(problems, [
      "Records.Selection: a type in the Promise API, a value in the Effect API",
      "Records.Options: only in the Promise API",
      "Wagmi: only in the Promise API",
      "Name.parse: allowed to differ, but the APIs agree; remove it from the list"
    ])
  })
})

describe("moduleExports", () => {
  it.effect("follows re-exports and tells values from types", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "api-parity-" })
      const files = {
        "tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["*.ts"] }),
        "Root.ts":
          "export const get = () => 1\nexport interface Options {}\nexport declare namespace get { type A = 1 }",
        "Twin.ts": "export * from \"./Root.ts\"\nexport { get as read } from \"./Root.ts\"\nexport type Alias = number"
      }
      for (const [file, source] of Object.entries(files)) yield* fs.writeFileString(path.join(root, file), source)

      const exports = yield* moduleExports(path.join(root, "tsconfig.json"), [path.join(root, "Twin.ts")])

      assert.deepStrictEqual(
        exports.get(path.join(root, "Twin.ts")),
        new Map([["get", "value"], ["Options", "type"], ["read", "value"], ["Alias", "type"]])
      )
    }).pipe(Effect.provide(NodeServices.layer)))
})
