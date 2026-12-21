/**
 * ENSv1 to ENSv2 migration: whether a name can migrate and what it becomes, and the write that migrates it with its
 * resolver, records and subnames.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/migration/get.ts"
import * as Root from "../Migration.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * How an ENSv1 name moves to ENSv2; see `Migration.Route` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Route = Root.Route

/**
 * Why a name cannot migrate now; see `Migration.Blocker` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Blocker = Root.Blocker

/**
 * Where a name's records end up; see `Migration.ResolverPlan` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverPlan = Root.ResolverPlan

/**
 * The resolver a migration gives the name; see `Migration.ResolverChoice` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ResolverChoice = Root.ResolverChoice

/**
 * Migration state of one name; see `Migration.Status` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Status = Root.Status

/**
 * What the client's indexer found to carry over; see `Migration.Discovery` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Discovery = Root.Discovery

/**
 * One name to migrate, with what to carry over; see `Migration.NameInput` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type NameInput = Root.NameInput

/**
 * A name a migration leaves on ENSv1, and why.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type LeftBehind = Root.LeftBehind

/**
 * What a migration returns once sent; see `Migration.Output` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Output = Root.Output

/**
 * Reads whether a name can migrate from ENSv1 to ENSv2, and what it becomes there; see `Migration.get` in the Promise
 * API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  options: Root.get.Parameters
): Effect.Effect<Root.get.Value, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.get(ens, options))

/**
 * Migrates ENSv1 names to ENSv2 with their resolver, records and subnames; see `Migration.migrate` in the Promise API.
 * The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const migrate: typeof Root.migrate = Root.migrate
