// Corpus entries are read when the test file loads, to define one test per entry, so files are read synchronously.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"

import * as Schema from "effect/Schema"
import { keccak256, toHex } from "viem"

import { Command } from "../commands/index.ts"

/**
 * A shrunk failing sequence, replayed by `corpus.fuzz.test.ts` from then on.
 *
 * @internal
 */
export const Entry = Schema.Struct({
  /** The seed of the run that found it. */
  seed: Schema.Number,
  /** Why it failed when found. */
  failure: Schema.String,
  commands: Schema.Array(Command)
})

/**
 * @internal
 */
export type Entry = typeof Entry.Type

const folder = new URL("../corpus/", import.meta.url)

/**
 * Saves `entry` under a name derived from its commands, and returns the file name.
 *
 * @internal
 */
export const save = (entry: Entry): string => {
  const file = `${keccak256(toHex(JSON.stringify(entry.commands))).slice(2, 14)}.json`
  mkdirSync(folder, { recursive: true })
  writeFileSync(new URL(file, folder), `${JSON.stringify(entry, null, 2)}\n`)

  return file
}

/**
 * Every saved entry, by file name.
 *
 * @internal
 */
export const load = (): ReadonlyArray<readonly [file: string, entry: Entry]> =>
  readdirSync(folder).filter((file) => file.endsWith(".json")).map((file) => [
    file,
    Schema.decodeUnknownSync(Schema.fromJsonString(Entry))(readFileSync(new URL(file, folder), "utf8"))
  ])
