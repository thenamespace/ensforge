/**
 * Arbitraries of ENS names for property tests, as `effect/Arbitrary` values: run them with `@effect/vitest`'s
 * `it.prop` and `it.effect.prop`, or with `Arbitrary.checkEffect`.
 *
 * @stability unstable
 * @since 1.3.0
 */
import * as Name from "@ensforge/sdk/Name"
import * as Arbitrary from "effect/Arbitrary"
import * as Schema from "effect/Schema"
import { labelhash } from "viem"

// Lowercase and uppercase ASCII, digits, hyphens, Latin letters with marks, Greek, Han and emoji: names users type,
// including ones normalization changes.
const characters = [..."abcxyzABZ019-_", ..."éüßΣαω", ..."日本名", ..."😀🚀"]

/**
 * A label ENSIP-15 accepts, of one to twelve characters, often one normalization changes (uppercase, `ß`, `Σ`).
 *
 * **Example** (Every label is valid)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { NameArbitrary } from "@ensforge/testing"
 * import * as Arbitrary from "effect/Arbitrary"
 * import * as Effect from "effect/Effect"
 *
 * const labels = await Effect.runPromise(Arbitrary.sampleEffect(NameArbitrary.label, { count: 20 }))
 *
 * labels.every(Name.isValid) // => true
 * ```
 *
 * @stability unstable
 * @category testing
 * @since 1.3.0
 */
export const label: Arbitrary.Arbitrary<string> = Arbitrary.array(
  Arbitrary.schema(Schema.Literals(characters)),
  { minLength: 1, maxLength: 12 }
).pipe(
  Arbitrary.map((chars) => chars.join("")),
  Arbitrary.filter(Name.isValid)
)

/**
 * A name of one to four `label`s that ENSIP-15 accepts, not always normalized.
 *
 * **Example** (A property over names)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { NameArbitrary } from "@ensforge/testing"
 * import * as Arbitrary from "effect/Arbitrary"
 * import * as Effect from "effect/Effect"
 *
 * const result = await Effect.runPromise(
 *   Arbitrary.checkEffect(NameArbitrary.name, (name) => Name.namehashUnsafe(name) === Name.namehashUnsafe(Name.normalizeUnsafe(name)))
 * )
 *
 * result._tag // => "Passed"
 * ```
 *
 * @stability unstable
 * @category testing
 * @since 1.3.0
 */
export const name: Arbitrary.Arbitrary<string> = Arbitrary.array(label, { minLength: 1, maxLength: 4 }).pipe(
  Arbitrary.map((labels) => labels.join(".")),
  Arbitrary.filter(Name.isValid)
)

/**
 * A `name` and its ENSIP-15 normalized form, for checking that an app normalizes what users type.
 *
 * **Example** (Normalizing is idempotent)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { NameArbitrary } from "@ensforge/testing"
 * import * as Arbitrary from "effect/Arbitrary"
 * import * as Effect from "effect/Effect"
 *
 * const result = await Effect.runPromise(
 *   Arbitrary.checkEffect(NameArbitrary.normalizationPair, ({ normalized }) => Name.normalizeUnsafe(normalized) === normalized)
 * )
 *
 * result._tag // => "Passed"
 * ```
 *
 * @stability unstable
 * @category testing
 * @since 1.3.0
 */
export const normalizationPair: Arbitrary.Arbitrary<{ readonly input: string; readonly normalized: string }> = Arbitrary
  .map(name, (input) => ({ input, normalized: Name.normalizeUnsafe(input) }))

/**
 * An encoded label (`[<labelhash>]`, ENSIP-1): the labelhash of a normalized `label`, as names whose label is unknown
 * are written.
 *
 * **Example** (Encoded labels decode to their hash)
 *
 * ```ts import.meta.vitest
 * import { NameArbitrary } from "@ensforge/testing"
 * import * as Arbitrary from "effect/Arbitrary"
 * import * as Effect from "effect/Effect"
 *
 * const [encoded] = await Effect.runPromise(Arbitrary.sampleEffect(NameArbitrary.encodedLabel, { count: 1 }))
 *
 * encoded!.length // => 66
 * ```
 *
 * @stability unstable
 * @category testing
 * @since 1.3.0
 */
export const encodedLabel: Arbitrary.Arbitrary<string> = Arbitrary.map(
  label,
  (value) => `[${labelhash(Name.normalizeUnsafe(value)).slice(2)}]`
)

/**
 * Labels ENSIP-15 accepts that sit at its edges: the shortest and long labels, hyphens and a leading underscore,
 * digits, emoji sequences (ZWJ, keycap, skin tone), combining marks, characters normalization maps (fullwidth,
 * uppercase), Greek with a final sigma, `ß` and an encoded label.
 *
 * **Example** (Every edge-case label is valid)
 *
 * ```ts import.meta.vitest
 * import { Name } from "@ensforge/sdk"
 * import { NameArbitrary } from "@ensforge/testing"
 * import * as Arbitrary from "effect/Arbitrary"
 * import * as Effect from "effect/Effect"
 *
 * const labels = await Effect.runPromise(Arbitrary.sampleEffect(NameArbitrary.edgeCaseLabel, { count: 30 }))
 *
 * labels.every(Name.isValid) // => true
 * ```
 *
 * @stability unstable
 * @category testing
 * @since 1.3.0
 */
export const edgeCaseLabel: Arbitrary.Arbitrary<string> = Arbitrary.schema(Schema.Literals([
  "a",
  "0",
  "a".repeat(63),
  "a".repeat(255),
  "a-b",
  "-ab",
  "ab-",
  "_ab",
  "123",
  "ABC",
  "é",
  "ｅｎｓ",
  "σοφος",
  "straße",
  "👨‍👩‍👧",
  "1️⃣",
  "👍🏽",
  "🏳️‍🌈",
  "日本",
  `[${labelhash("eth").slice(2)}]`
]))
