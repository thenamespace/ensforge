/**
 * The ENSv1 NameWrapper: its fuses by name, fuse masks built from and read as fuse names, a wrapped name's data, and
 * the writes that wrap, unwrap, burn fuses and sync expiries. The helpers and writes are the Promise API's values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/wrapper/getFuses.ts"
import * as Root from "../Wrapper.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * The single fuses of the NameWrapper, as bits; see `Wrapper.fuses` in the Promise API.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const fuses: typeof Root.fuses = Root.fuses

/**
 * The name of a NameWrapper fuse.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Fuse = Root.Fuse

/**
 * What the NameWrapper holds for a wrapped name; see `Wrapper.Data` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Data = Root.Data

/**
 * What planning a `Wrapper` write fails with.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type WriteErrorType = Root.WriteErrorType

/**
 * The fuse mask with every fuse in `names` burned; see `Wrapper.encodeFuses` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const encodeFuses: typeof Root.encodeFuses = Root.encodeFuses

/**
 * The fuse mask with every fuse in `names` burned, throwing for an unknown name; see `Wrapper.encodeFusesUnsafe` in
 * the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const encodeFusesUnsafe: typeof Root.encodeFusesUnsafe = Root.encodeFusesUnsafe

/**
 * Checks whether a fuse mask has every fuse in `names` burned; see `Wrapper.hasFuse` in the Promise API.
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const hasFuse: typeof Root.hasFuse = Root.hasFuse

/**
 * The names of the fuses a mask has burned; see `Wrapper.decodeFuses` in the Promise API.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const decodeFuses: typeof Root.decodeFuses = Root.decodeFuses

/**
 * Reads a wrapped name's holder, fuses and expiry; see `Wrapper.getFuses` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getFuses = (
  options: Root.getFuses.Parameters
): Effect.Effect<Data | null, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getFuses(ens, options))

/**
 * Wraps an ENSv1 name in the NameWrapper; see `Wrapper.wrap` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const wrap: typeof Root.wrap = Root.wrap

/**
 * Unwraps a wrapped ENSv1 name; see `Wrapper.unwrap` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const unwrap: typeof Root.unwrap = Root.unwrap

/**
 * Burns owner-controlled fuses on a wrapped name; see `Wrapper.setFuses` in the Promise API. The same write as there:
 * send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setFuses: typeof Root.setFuses = Root.setFuses

/**
 * Burns fuses on a wrapped subname and sets its expiry; see `Wrapper.setChildFuses` in the Promise API. The same write
 * as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setChildFuses: typeof Root.setChildFuses = Root.setChildFuses

/**
 * Syncs the NameWrapper's expiry of wrapped `.eth` names with the registrar's; see `Wrapper.sync` in the Promise API.
 * The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const sync: typeof Root.sync = Root.sync
