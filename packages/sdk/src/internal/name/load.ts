import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Parts } from "./parts.ts"
import { type NameData, readName } from "./read.ts"
import { classify, type RegistryState, toRegistryState } from "./state.ts"

/**
 * A name's registry data, its kind, and its state in ENS's registries.
 *
 * @internal
 */
export interface Loaded {
  readonly data: NameData
  readonly kind: Name.Kind
  readonly state: RegistryState
}

/**
 * Reads and classifies a name in ENS's registries, in two batched rounds.
 *
 * @internal
 */
export const load = (reader: Reader, parts: Parts): Effect.Effect<Loaded, EnsforgeError.EnsforgeError> =>
  Effect.map(readName(reader, parts), (data) => {
    const kind = classify(data, reader.ens.deployment)

    return { data, kind, state: toRegistryState(data, kind, reader.ens.deployment) }
  })
