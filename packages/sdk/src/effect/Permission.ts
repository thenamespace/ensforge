/**
 * Who may change a name and its records: the permission engine every write uses to refuse before signing, and the
 * write that grants record access.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as explainer from "../internal/permission/explain.ts"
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
 * An ENSv2 change `Permission.explain` explains beyond the operations `Permission.check` answers.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegistryAction = Root.RegistryAction

/**
 * A change `Permission.explain` explains: an operation, or an ENSv2 registry action.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Action = Root.Action

/**
 * An account that may perform an action, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Holder = Root.Holder

/**
 * The asked account's answer for one action.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type AccountCheck = Root.AccountCheck

/**
 * One action on the name: the rule, who may perform it, and the asked account's answer.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ActionExplanation = Root.ActionExplanation

/**
 * Who may do what with a name, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Explanation = Root.Explanation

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
 * Explains who may do what with a name, and why; see `Permission.explain` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const explain = (
  options: Root.explain.Parameters
): Effect.Effect<Explanation, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => explainer.explain(ens, options))

/**
 * Grants or revokes an account's access to a name's records; see `Permission.setRecordAccess` in the Promise API. The
 * same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setRecordAccess: typeof Root.setRecordAccess = Root.setRecordAccess
