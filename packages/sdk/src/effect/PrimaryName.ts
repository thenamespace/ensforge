/**
 * Primary names: the name an address chose to be shown as (ENSIP-19 reverse resolution), on Ethereum and on L2s.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/reverse/get.ts"
import type * as Root from "../PrimaryName.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * Reads the primary name of an address (ENSIP-19), checked to resolve back to the address; see `PrimaryName.get` in
 * the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get: {
  (
    options: Root.get.Parameters & { readonly strict: true }
  ): Effect.Effect<string, EnsforgeError.EnsforgeError, Ensforge>
  (options: Root.get.Parameters): Effect.Effect<string | null, EnsforgeError.EnsforgeError, Ensforge>
} = (options: Root.get.Parameters) => Effect.flatMap(Ensforge, (ens) => reads.get(ens, options)) as never
