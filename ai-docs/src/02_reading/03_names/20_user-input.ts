/**
 * @title Checking a name a user typed
 *
 * Normalize input before you look it up, show the beautified form, and say
 * what is wrong with a name ENSIP-15 rejects.
 */
import type { Ensforge } from "@ensforge/sdk"
import { Name } from "@ensforge/sdk"
import * as Result from "effect/Result"

export const program = async (_ens: Ensforge.Ensforge, name: string) => {
  // Input as a user might type it: other casing and stray spaces.
  const input = `  ${name.toUpperCase()} `

  // `normalize` returns a `Result`, so invalid input is a value, not a throw.
  // Reads normalize for you; normalize yourself to compare or store names.
  const normalized = Name.normalize(input.trim())
  if (Result.isFailure(normalized)) {
    // Each label with its error, such as "illegal mixture: Cyrillic + Latin".
    const problems = Name.split(input.trim()).filter((label) => label.error !== null)

    return { valid: false, problems: problems.map((label) => `${label.input}: ${label.error}`) } as const
  }

  return {
    valid: true,
    // The key to store and compare.
    normalized: normalized.success,
    // The form to show: it restores emoji presentation that normalization drops.
    display: Name.beautifyUnsafe(normalized.success),
    // A label that reads like an address could trick a user into sending funds.
    looksLikeAddress: Name.looksLikeAddress(normalized.success)
  } as const
}
