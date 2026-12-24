import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import type { Reader } from "../rpc/reader.ts"
import { type Parts, partsOf } from "./parts.ts"
import type { Planned } from "./planned.ts"
import { type NameData, readName } from "./read.ts"
import { classify, type RegistryState, toRegistryState } from "./state.ts"

/**
 * A name's registry data, its kind, and its state in ENS's registries.
 *
 * @internal
 */
export interface Loaded {
  /** With the resolver, TTL and subregistry the earlier plans of the send set, as `state` has them. */
  readonly data: NameData
  readonly kind: Name.Kind
  readonly state: RegistryState
  /** What the earlier plans of the send change. */
  readonly planned: Planned
}

// Only a write sent after others needs it, so reads leave it and the ABIs it decodes with out of the bundle.
const plannedModule = Effect.promise(() => import("./planned.ts"))

/**
 * What the earlier plans of the send leave in a name's registry entry, on the reader's chain: `plannedEntry`, which
 * loads only when there are any.
 *
 * @internal
 */
export const plannedOf = (
  reader: Reader,
  parts: Parts,
  contracts?: ReadonlyArray<Address | undefined>
): Effect.Effect<Planned> =>
  reader.earlier.length === 0
    ? Effect.succeed({})
    : Effect.map(plannedModule, ({ plannedEntry }) => plannedEntry(reader, parts, contracts))

/**
 * {@link load} for a name an earlier plan of the send may leave in another registry than the one it was read in.
 *
 * @internal
 */
export const loadEntry = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts
): Effect.fn.Return<Loaded, EnsforgeError.EnsforgeError> {
  const read = yield* readName(reader, parts)
  const { data, planned } = reader.earlier.length === 0
    ? { data: read, planned: {} }
    : (yield* plannedModule).applyPlanned(reader, read)
  const kind = classify(data, reader.ens.deployment)

  return { data, kind, state: toRegistryState(data, kind, reader.ens.deployment), planned }
})

/**
 * Fails with `PlanStale` when an earlier plan of the send gives the name's parent another subregistry than the one the
 * name was read in: a write there would land in a registry ENS no longer reads.
 *
 * @internal
 */
export const requireCurrentRegistry = Effect.fnUntraced(function*(
  reader: Reader,
  { data: { parts, v2 } }: Loaded
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  if (reader.earlier.length === 0 || v2 === undefined || parts.isEth2ld || !parts.name.includes(".")) return

  const parent = partsOf(parts.name.slice(parts.name.indexOf(".") + 1))
  const planned = yield* plannedModule
  if (!planned.maySetSubregistry(reader, parent)) return

  const { planned: { subregistry } } = yield* loadEntry(reader, parent)
  if (subregistry === undefined || isAddressEqual(subregistry, v2.registry)) return

  return yield* planned.movedRegistry(reader, { name: parts.name, parent: parent.name, registry: v2.registry })
})

/**
 * Reads and classifies a name in ENS's registries, in two batched rounds.
 *
 * **Details**
 *
 * For a write sent with others, the resolver, TTL and subregistry are the ones the earlier writes leave the name with.
 * It fails with `PlanStale` when they move the name to another registry.
 *
 * @internal
 */
export const load = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts
): Effect.fn.Return<Loaded, EnsforgeError.EnsforgeError> {
  const loaded = yield* loadEntry(reader, parts)
  yield* requireCurrentRegistry(reader, loaded)

  return loaded
})
