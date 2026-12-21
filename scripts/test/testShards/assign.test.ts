import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

import { assignShards, durationsOf } from "../../testShards/assign.ts"

describe("assignShards", () => {
  it("balances shards by recorded duration, longest file first", () => {
    const durations = new Map([["a", 60], ["b", 30], ["c", 20], ["d", 10]])

    assert.deepStrictEqual(assignShards(["a", "b", "c", "d"], durations, 2), [["a"], ["b", "c", "d"]])
  })

  it("counts a file with no recorded time as the median, and puts every file in exactly one shard", () => {
    const durations = new Map([["a", 50], ["b", 10], ["c", 30]])

    assert.deepStrictEqual(assignShards(["a", "b", "c", "new"], durations, 2), [["a", "b"], ["c", "new"]])
  })

  it("splits evenly by count without a report", () => {
    assert.deepStrictEqual(assignShards(["a", "b", "c"], new Map(), 2), [["a", "c"], ["b"]])
  })
})

describe("durationsOf", () => {
  it.effect("reads each file's duration from a Vitest JSON report, relative to the root", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "shards-" })
      const report = path.join(dir, "report.json")

      yield* fs.writeFileString(
        report,
        JSON.stringify({ testResults: [{ name: path.join(dir, "test/a.test.ts"), startTime: 1000, endTime: 4500 }] })
      )

      assert.deepStrictEqual(yield* durationsOf(report, dir), new Map([["test/a.test.ts", 3500]]))
    }).pipe(Effect.provide(NodeServices.layer)))
})
