import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"

// Splits test files into CI shards by how long each took on main, so every shard takes about as long: the longest
// file first, each onto the lightest shard. A file with no recorded time (new, or no report yet) counts as the median
// of the known ones.

const Report = Schema.fromJsonString(
  Schema.Struct({
    testResults: Schema.Array(Schema.Struct({ name: Schema.String, startTime: Schema.Number, endTime: Schema.Number }))
  })
)

/** Each file's duration in milliseconds from a Vitest JSON report (`--reporter=json`), keyed by path from `root`. */
export const durationsOf = Effect.fn("testShards.durationsOf")(function*(reportFile: string, root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const report = yield* fs.readFileString(reportFile).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Report)))

  return new Map(report.testResults.map((file) => [path.relative(root, file.name), file.endTime - file.startTime]))
})

/** `files` in `count` shards of about equal recorded duration; each shard's files sorted by path. */
export const assignShards = (
  files: ReadonlyArray<string>,
  durations: ReadonlyMap<string, number>,
  count: number
): ReadonlyArray<ReadonlyArray<string>> => {
  const known = files.flatMap((file) => durations.get(file) ?? []).sort((a, b) => a - b)
  const unknown = known[Math.floor(known.length / 2)] ?? 1
  const weighted = files
    .map((file) => ({ file, duration: durations.get(file) ?? unknown }))
    .sort((a, b) => b.duration - a.duration || a.file.localeCompare(b.file))
  const shards = Array.from({ length: count }, () => ({ total: 0, files: [] as Array<string> }))

  for (const { duration, file } of weighted) {
    const lightest = shards.reduce((min, shard) => (shard.total < min.total ? shard : min))
    lightest.files.push(file)
    lightest.total += duration
  }

  return shards.map((shard) => shard.files.sort())
}
