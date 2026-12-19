import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { hexToBigInt } from "viem"

import type * as InputError from "../../InputError.ts"
import type * as Name from "../../Name.ts"
import { labelhash, normalize } from "./normalize.ts"

/**
 * The labels of a name, after normalizing it.
 *
 * @internal
 */
export const parse = (name: string): Result.Result<Name.Parsed, InputError.InputError> =>
  Result.map(normalize(name), (normalized) => {
    const labels = normalized === "" ? [] : Str.split(".")(normalized)

    return {
      labels,
      label: labels[0] ?? "",
      tld: labels.at(-1) ?? "",
      parent: labels.length > 1 ? Arr.join(labels.slice(1), ".") : null,
      is2ld: labels.length === 2,
      isSubname: labels.length > 2
    }
  })

/**
 * The ERC-721 token ID of a `.eth` second-level name in the ENSv1 registrar: its first label's hash as a number.
 *
 * @internal
 */
export const toTokenId = (name: string): Result.Result<bigint, InputError.InputError> =>
  Result.flatMap(parse(name), (parsed) => Result.map(labelhash(parsed.label), hexToBigInt))
