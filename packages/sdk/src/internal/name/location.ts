import * as Deployments from "@ensforge/contracts/Deployments"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"

import type * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import type { L2Location } from "../namespace/l2State.ts"
import { servingResolver } from "../resolver/serving.ts"
import { on, type Reader } from "../rpc/reader.ts"
import { findResolver, type FoundResolver } from "../rpc/universalResolver.ts"
import type { Parts } from "./parts.ts"
import { probeServed } from "./served.ts"

// How long a client remembers where a name lives.
const lifetime = 60_000

/**
 * `compute`, or what it returned for `key` on this client in the last minute. Reads at a block the caller chose are
 * not remembered: they answer about the past.
 *
 * @internal
 */
export const remember = <A, E>(reader: Reader, key: string, compute: Effect.Effect<A, E>): Effect.Effect<A, E> => {
  if (reader.pinned) return compute

  const memo = stateOf(reader.ens).memo

  return Effect.gen(function*() {
    const now = yield* Clock.currentTimeMillis
    const entry = memo.get(key)
    // Each key stores one kind of value: the caller's `A`.
    if (entry !== undefined && entry.expiresAt > now) return entry.value as A

    const value = yield* compute
    // Entries are stored in the order they expire, so a client that reads many names keeps only the last minute's.
    memo.delete(key)
    for (const [stored, { expiresAt }] of memo) {
      if (expiresAt > now) break

      memo.delete(stored)
    }
    memo.set(key, { expiresAt: now + lifetime, value })

    return value
  })
}

/**
 * Forgets where `names` and their descendants live, after a write that may have moved them (a new resolver, owner or
 * registry). Without `names` (a write that does not say what it changes) it forgets every location.
 *
 * @internal
 */
export const forgetLocations = (
  ens: Ensforge.Ensforge,
  names: ReadonlyArray<string> | undefined
): Effect.Effect<void> =>
  Effect.sync(() => {
    const memo = stateOf(ens).memo
    if (names === undefined) return memo.clear()

    // Keys are `<kind>:<name>` or `<kind>:<name>@<resolver>` (`remember`'s callers below).
    for (const key of memo.keys()) {
      const name = key.slice(key.indexOf(":") + 1).split("@")[0] ?? ""
      if (names.some((touched) => name === touched || name.endsWith(`.${touched}`))) memo.delete(key)
    }
  })

/**
 * How a name no registry holds is served, and where it lives.
 *
 * @internal
 */
export interface ServedLocation {
  /** `l2` for a name in an L2 namespace; otherwise how the resolver serves it, if at all. */
  readonly kind: "offchain" | "wildcard" | "l2" | null
  readonly location: Name.Location | null
}

/**
 * Where a name no registry holds lives, from the ancestor's resolver that serves it: an L2 namespace, which needs no
 * probe, or, when the resolver serves it through a gateway, the off-chain provider (`null` when ensforge does not know
 * it). The locator loads only here, so reading names in ENS costs no bundle for it.
 *
 * @internal
 */
export const servedLocation = (
  reader: Reader,
  parts: Parts,
  served: FoundResolver
): Effect.Effect<ServedLocation, EnsforgeError.EnsforgeError> =>
  remember(
    reader,
    `served:${parts.name}@${served.address}`,
    Effect.gen(function*() {
      const { locate } = yield* Effect.promise(() => import("../namespace/locate.ts"))
      const located = yield* locate(reader, parts, served)
      if (located?.kind === "l2") return { kind: "l2", location: located }

      const kind = yield* probeServed(reader, parts, served.address)

      return kind === "offchain"
        ? { kind, location: located ?? { kind: "offchain", provider: null, parent: served.level } }
        : { kind, location: null }
    })
  )

/**
 * The L2 namespace a name lives in, or `null` for names in ENS and off-chain ones: a parent's resolver, behind the
 * ENSv1 bridge too, that belongs to one of the deployment's namespaces. It costs one `findResolver`, batched with the
 * caller's reads; the locator loads only for names such a resolver serves.
 *
 * @internal
 */
export const l2LocationOf = (
  reader: Reader,
  parts: Parts
): Effect.Effect<L2Location | null, EnsforgeError.EnsforgeError> =>
  remember(
    reader,
    `l2:${parts.name}`,
    Effect.gen(function*() {
      const found = yield* findResolver(reader, parts)
      if (found === null || !found.inherited) return null

      const served = yield* servingResolver(reader, parts.name, found)
      if (served === null || !served.inherited) return null
      if (Deployments.namespaceOf({ profile: reader.ens.deployment, resolver: served.address }) === undefined) {
        return null
      }

      const { locate } = yield* Effect.promise(() => import("../namespace/locate.ts"))
      const located = yield* locate(reader, parts, served)

      return located?.kind === "l2" ? located : null
    })
  )

/**
 * The reader for an L2 name's chain, or `null` when the client cannot reach it: reads then fall back to Ethereum,
 * and `strict` reads fail with `ChainNotConfigured`.
 *
 * @internal
 */
export const l2Reader = (
  reader: Reader,
  location: L2Location,
  strict: boolean
): Result.Result<Reader | null, ConfigError.ConfigError> => {
  const l2 = on(reader, location.chainId)
  if (Result.isSuccess(l2) || strict) return l2

  return Result.succeed(null)
}
