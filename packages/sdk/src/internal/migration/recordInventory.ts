import * as Effect from "effect/Effect"
import * as Str from "effect/String"
import { type Hex, isHex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { callIndexer } from "../indexer/call.ts"
import type { RecordSelection } from "../records/copy.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The record keys an indexer has seen set for a name.
 *
 * @internal
 */
export interface RecordInventory {
  /** The keys a migration copies, as the indexer spells them (`text:url`, `addr:60`, `contenthash`). */
  readonly keys: ReadonlyArray<string>
  readonly selection: RecordSelection
  /** Keys a migration cannot copy: public keys (no ENSv2 resolver stores one) and keys of unknown kinds. */
  readonly skipped: ReadonlyArray<string>
  /** The indexer listed every key. */
  readonly complete: boolean
}

const decimal = /^\d+$/u

/**
 * Every record key the indexer lists for `name` on its current resolver, sorted into what a migration copies and
 * what it cannot. `null` without an indexer, with one that serves no record inventory, or when it does not know the
 * name: the caller then fails closed or copies the common keys.
 *
 * @internal
 */
export const recordInventory = Effect.fnUntraced(function*(
  reader: Reader,
  name: string
): Effect.fn.Return<RecordInventory | null, EnsforgeError.EnsforgeError> {
  if (reader.ens.config.indexer === undefined) return null

  const answer = yield* callIndexer(reader.ens, "getRecords", { name, namespace: "ens", values: false }, reader.context)
    .pipe(
      Effect.catchIf(
        (error) =>
          error._tag === "IndexerError"
          && (error.reason._tag === "IndexerNotFound" || error.reason._tag === "IndexerUnsupported"),
        () => Effect.succeed(null)
      )
    )
  if (answer === null || answer.inventory === null) return null

  const keys: Array<string> = []
  const texts: Array<string> = []
  const coinTypes: Array<bigint> = []
  const interfaces: Array<Hex> = []
  const data: Array<string> = []
  const skipped: Array<string> = []
  let contentHash = false
  let abi = false
  let nameRecord = false
  // Keys the indexer cannot read still name a record the resolver holds: the copy reads them on-chain.
  for (const key of [...answer.inventory.keys, ...answer.inventory.unsupportedKeys]) {
    const [kind = "", ...rest] = Str.split(":")(key)
    const value = rest.join(":")
    if (kind === "text" && value !== "") texts.push(value)
    else if (kind === "addr" && decimal.test(value)) coinTypes.push(BigInt(value))
    else if (kind === "interface" && isHex(value) && value.length === 10) interfaces.push(value)
    else if (kind === "data" && value !== "") data.push(value)
    else if (key === "contenthash") contentHash = true
    else if (kind === "abi") abi = true
    else if (key === "name") nameRecord = true
    else {
      skipped.push(key)
      continue
    }
    keys.push(key)
  }

  return {
    keys,
    selection: { texts, coinTypes, contentHash, abi, interfaces, data, nameRecord, probe: false },
    skipped,
    complete: answer.completeness === "full"
  }
})
