/**
 * Who may change a name and its records: the permission engine every write uses to refuse before signing, and the
 * write that grants record access.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/permission/summary.ts"
import * as Root from "../Permission.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A change to a name; see `Permission.NameOperation` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameOperation = Root.NameOperation

/**
 * A record on the name's resolver; see `Permission.RecordOperation` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RecordOperation = Root.RecordOperation

/**
 * Any operation `Permission.check` answers for.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Operation = Root.Operation

/**
 * Why an account may make a change; see `Permission.Authority` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Authority = Root.Authority

/**
 * The answer for one operation; see `Permission.Check` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Check = Root.Check

/**
 * Record access as `Permission.get` reports it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RecordAccess = Root.RecordAccess

/**
 * What an account may do with a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Summary = Root.Summary

/**
 * Checks whether an account may perform one operation on a name or its records; see `Permission.check` in the
 * Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const check = (options: Root.check.Parameters): Effect.Effect<Check, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.check(ens, options))

/**
 * Reads what an account may do with a name; see `Permission.get` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (options: Root.get.Parameters): Effect.Effect<Summary, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

/**
 * Grants or revokes an account's access to a name's records; see `Permission.setRecordAccess` in the Promise API. The
 * same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setRecordAccess: typeof Root.setRecordAccess = Root.setRecordAccess
