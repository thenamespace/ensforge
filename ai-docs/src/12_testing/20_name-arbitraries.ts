/**
 * @title Property tests over names
 *
 * `NameArbitrary` generates names users type, including ones normalization
 * changes. Check an application's own name handling against them, with
 * `it.prop` from `@effect/vitest` or with `Arbitrary.checkEffect`.
 */
import { Name } from "@ensforge/sdk"
import { NameArbitrary } from "@ensforge/testing"
import { Effect } from "effect"
import * as Arbitrary from "effect/Arbitrary"

// An application's own function: the name it stores for what the user typed.
const storedName = (input: string) => Name.normalizeUnsafe(input.trim())

export const program = async () => {
  // `normalizationPair` gives what the user typed and its ENSIP-15 normalized
  // form. Storing either must give the same name.
  const result = await Effect.runPromise(
    Arbitrary.checkEffect(
      NameArbitrary.normalizationPair,
      ({ input, normalized }) => storedName(input) === storedName(normalized)
    )
  )

  if (result._tag !== "Passed") throw new Error(`Failed for ${JSON.stringify(result)}`)

  return result._tag
}
