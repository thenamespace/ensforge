/**
 * Primary names: the name an address chose to be shown as (ENSIP-19 reverse resolution), on Ethereum and on L2s.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as claims from "../internal/reverse/claim.ts"
import * as reads from "../internal/reverse/get.ts"
import * as Root from "../PrimaryName.ts"
import type * as Write from "../Write.ts"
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

/**
 * Reads the primary names of many addresses at once (ENSIP-19), aligned with the addresses; see `PrimaryName.getMany`
 * in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getMany = (
  options: Root.getMany.Parameters
): Effect.Effect<ReadonlyArray<string | null>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getMany(ens, options))

/**
 * Sets or clears a primary name, or relays a signed claim; see `PrimaryName.set` in the Promise API. Send it with
 * `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const set: (options: Root.set.Options) => Write.Write<void, Root.set.ErrorType> = Root.set

/**
 * Signs a claim to a primary name on one or more L2s, for anyone to relay with `PrimaryName.set`; see
 * `PrimaryName.signClaim` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const signClaim = (
  options: Root.signClaim.Parameters
): Effect.Effect<Root.signClaim.ReturnType, Root.signClaim.ErrorType, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => claims.signClaim(ens, options)) as Effect.Effect<
    Root.signClaim.ReturnType,
    Root.signClaim.ErrorType,
    Ensforge
  >
