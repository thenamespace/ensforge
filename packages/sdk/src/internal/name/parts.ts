import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToHex, type Hex } from "viem"
import { labelhash as viemLabelhash, namehash as viemNamehash, packetToBytes } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { encodedLabel, invalidName, normalize } from "./normalize.ts"

/**
 * A normalized, non-root name with the hashes and encodings reads key on.
 *
 * @internal
 */
export interface Parts {
  readonly name: string
  readonly label: string
  readonly labelhash: Hex
  readonly node: Hex
  readonly dns: Hex
  /** The first label is known only by its hash (`[af2c…]`): label-keyed reads are skipped. */
  readonly encodedLabel: boolean
  /** A `.eth` second-level name such as `nick.eth`. */
  readonly isEth2ld: boolean
}

/**
 * The parts of a name, normalizing it; the root has no state and fails as an invalid name.
 *
 * @internal
 */
export const parts = (name: string, context: EnsforgeError.Context): Result.Result<Parts, InputError.InputError> =>
  Result.flatMap(normalize(name, context), (normalized) => {
    if (normalized === "") return Result.fail(invalidName(name, { detail: "the root name has no state" }, context))

    return Result.succeed(partsOf(normalized))
  })

/**
 * The parts of a name that is already normalized and not the root.
 *
 * @internal
 */
export const partsOf = (normalized: string): Parts => {
  const labels = Str.split(".")(normalized)
  const label = labels[0] ?? ""

  return {
    name: normalized,
    label,
    labelhash: viemLabelhash(label),
    node: viemNamehash(normalized),
    dns: bytesToHex(packetToBytes(normalized)),
    encodedLabel: encodedLabel.test(label),
    isEth2ld: labels.length === 2 && labels[1] === "eth"
  }
}

/**
 * The name and each of its ancestors, from the name itself up to its TLD.
 *
 * @internal
 */
export const levelsOf = (normalized: string): ReadonlyArray<string> => {
  const labels = Str.split(".")(normalized)

  return Arr.map(labels, (_, index) => Arr.join(labels.slice(index), "."))
}
