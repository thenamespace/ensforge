/**
 * The name states the ENS devnets seed, and how a test selects them: by ID, by tags, or by the catalog case they
 * serve. Each devnet's `fixtures` module (`l1.fixtures`, and `l2Fixtures` on the L2 chains) is a `Selection` over what
 * its build seeded.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import { type Address, getAddress, type Hex } from "viem"

import type { L2Chain } from "./internal/l2Chains.ts"

/**
 * What a fixture recorded about the state it seeded: addresses, expiries and expected values, by key. `name` is
 * always among them.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Facts = { readonly [key: string]: string | number | boolean | bigint | null }

/**
 * Axis to value, such as `{ kind: "v1-wrapped", fuses: "CU" }`. Every fixture has a `kind` (`v1-unwrapped`,
 * `v1-wrapped`, `v2`, …); the other axes depend on the state.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Tags = { readonly [axis: string]: string }

/**
 * The devnet builds that seed Ethereum fixtures: `mainnet` (`Mainnet`, `L2`, `Indexed`), `sepolia` (`Sepolia`) and
 * `v1Live` (`V1Live`).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Profile = "mainnet" | "sepolia" | "v1Live"

/**
 * A seeded fixture: its ID, the name it seeded and that name's node, its tags, the catalog cases it serves and its
 * facts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Entry {
  readonly id: string
  readonly name: string
  readonly node: Hex
  readonly tags: Tags
  /** The IDs of the cases of ensforge's edge-case catalog this state serves, such as `O08`. */
  readonly cases: ReadonlyArray<string>
  readonly facts: Facts
}

/**
 * What a devnet build seeded.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Manifest {
  /** The profile of an Ethereum build, or the L2 chain. */
  readonly profile: Profile | L2Chain
  /** The timestamp of the build's single clock jump, and its length in seconds. */
  readonly clock: { readonly jumpedAt: bigint; readonly jump: bigint }
  readonly fixtures: ReadonlyArray<Entry>
}

/**
 * A fixture is not seeded on this devnet, several or none match a selection, or a seeded state failed its own check
 * while the devnet was built.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class FixtureError extends Data.TaggedError("FixtureError")<{
  readonly fixture: string
  readonly message: string
  readonly cause?: unknown
}> {}

/**
 * Selection over a seeded build: the `fixtures` module of a devnet chain. In devnet's Promise API (`devnetTest`), the
 * Effects are Promises.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Selection {
  /** The fixture with ID `id`; fails when this build did not seed it. */
  readonly byId: (id: string) => Effect.Effect<Entry, FixtureError>
  /** The fixtures that serve catalog case `id` (`O08`, `M:A3`). */
  readonly forCase: (id: string) => ReadonlyArray<Entry>
  /** The fixtures whose tags include every axis and value of `tags`. `{}` lists every fixture. */
  readonly where: (tags: Tags) => ReadonlyArray<Entry>
  /** The one fixture matching `tags`; fails when none or several match. */
  readonly one: (tags: Tags) => Effect.Effect<Entry, FixtureError>
}

/**
 * The address fact `key` of a fixture, checksummed.
 *
 * **Gotchas**
 *
 * Throws viem's `InvalidAddressError` when the fixture has no fact `key` or the fact is not an address.
 *
 * **Example** (The registrant a fixture recorded)
 *
 * ```ts import.meta.vitest
 * import { Fixtures } from "@ensforge/testing"
 *
 * const facts = { name: "v1-plain.eth", registrant: "0x9965507d1a55bcc2695c58ba16fb37d819b0a4dc" }
 *
 * Fixtures.factAddress(facts, "registrant") // => "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const factAddress = (facts: Facts, key: string): Address => getAddress(String(facts[key]))

/**
 * Selection over `manifest`: what a devnet's `fixtures` module exposes.
 *
 * **Example** (Select by tags)
 *
 * ```ts import.meta.vitest
 * import { Fixtures } from "@ensforge/testing"
 *
 * const fixtures = Fixtures.select({
 *   profile: "mainnet",
 *   clock: { jumpedAt: 0n, jump: 0n },
 *   fixtures: [{
 *     id: "v1.wrapped.locked",
 *     name: "w-parent.eth",
 *     node: "0x0000000000000000000000000000000000000000000000000000000000000000",
 *     tags: { kind: "v1-wrapped", fuses: "CU" },
 *     cases: [],
 *     facts: { name: "w-parent.eth" }
 *   }]
 * })
 *
 * fixtures.where({ kind: "v1-wrapped" }).map((fixture) => fixture.name) // => ["w-parent.eth"]
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const select = (manifest: Manifest): Selection => {
  const where = (tags: Tags): ReadonlyArray<Entry> =>
    Arr.filter(manifest.fixtures, (entry) => Object.entries(tags).every(([axis, value]) => entry.tags[axis] === value))

  return {
    byId: (id) =>
      Effect.fromNullishOr(manifest.fixtures.find((entry) => entry.id === id)).pipe(
        Effect.mapError(() => new FixtureError({ fixture: id, message: `is not seeded on ${manifest.profile}` }))
      ),
    forCase: (id) => Arr.filter(manifest.fixtures, (entry) => entry.cases.includes(id)),
    where,
    one: (tags) => {
      const found = where(tags)
      const [only] = found

      return found.length === 1 && only !== undefined
        ? Effect.succeed(only)
        : Effect.fail(
          new FixtureError({
            fixture: JSON.stringify(tags),
            message: `${found.length} fixtures match on ${manifest.profile}`
          })
        )
    }
  }
}
