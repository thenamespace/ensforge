import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import type { Reader } from "../rpc/reader.ts"
import { load, type Loaded } from "./load.ts"
import { levelsOf, type Parts, partsOf } from "./parts.ts"

/**
 * Loads the ancestors of a name below its TLD, nearest first, in the same batched rounds as the name. TLDs do not
 * expire.
 *
 * @internal
 */
export const loadAncestors = (
  reader: Reader,
  parts: Parts
): Effect.Effect<ReadonlyArray<Loaded>, EnsforgeError.EnsforgeError> =>
  Effect.forEach(levelsOf(parts.name).slice(1, -1), (ancestor) => load(reader, partsOf(ancestor)), {
    concurrency: "unbounded"
  })

/**
 * When a name stops resolving: the earliest expiry among the name and the ancestors it depends on.
 *
 * - An ENSv2 registry answers no entry past its expiry, so every ENSv2 ancestor counts.
 * - An ENSv1 subname keeps its registry record when an ancestor lapses. Only the `.eth` second-level name counts: once
 *   it expires, a new registrant, or ENSv2 after its launch, takes the whole tree.
 * - A name nothing holds or serves never resolves: `null`.
 *
 * @internal
 */
export const resolvesUntil = (
  state: Pick<Name.State, "expiry" | "status">,
  ancestors: ReadonlyArray<Loaded>
): bigint | null => {
  if (state.status === "available") return null

  return Arr.reduce(ancestors, state.expiry, (earliest, { data, state: ancestor }) => {
    if ((ancestor.protocol !== "v2" && !data.parts.isEth2ld) || ancestor.expiry === null) return earliest

    return earliest === null || ancestor.expiry < earliest ? ancestor.expiry : earliest
  })
}
