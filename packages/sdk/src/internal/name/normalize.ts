import { ens_beautify } from "@adraffy/ens-normalize"
import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import type { Hex } from "viem"
import { labelhash as viemLabelhash, namehash as viemNamehash, normalize as viemNormalize } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"

/**
 * A label known only by its hash, as ENS subgraphs and `Name.fromLabelhash` write it: `[<64 lowercase hex>]`.
 *
 * @internal
 */
export const encodedLabel = /^\[[0-9a-f]{64}\]$/u

/**
 * `InvalidName` for `input`, with ENSIP-15's reason as the detail when it gave one.
 *
 * @internal
 */
export const invalidName = (
  input: unknown,
  options: { readonly cause?: unknown; readonly detail?: string | undefined },
  context: EnsforgeError.Context = {}
): InputError.InputError =>
  new InputError.InputError({
    reason: new InputError.InvalidName({
      input,
      cause: options.cause,
      detail: options.detail ?? (Predicate.isError(options.cause) ? options.cause.message : undefined)
    }),
    ...context
  })

// ENSIP-15 rejects `[`, so each run of labels between encoded labels goes through `transform` as one name.
const eachRun = (name: string, transform: (run: string) => string): string => {
  const parts: Array<string> = []
  let run: Array<string> = []
  for (const label of Str.split(".")(name)) {
    if (!encodedLabel.test(label)) {
      run.push(label)
      continue
    }

    if (run.length > 0) parts.push(transform(Arr.join(run, ".")))
    run = []
    parts.push(label)
  }
  if (run.length > 0) parts.push(transform(Arr.join(run, ".")))

  return Arr.join(parts, ".")
}

/**
 * ENSIP-15 normalization that keeps encoded labels. The root is `""`.
 *
 * @internal
 */
export const normalize = (
  name: string,
  context?: EnsforgeError.Context
): Result.Result<string, InputError.InputError> => {
  if (name === "") return Result.succeed("")

  return Result.try({
    try: () => eachRun(name, viemNormalize),
    catch: (cause) => invalidName(name, { cause }, context)
  })
}

/**
 * ENSIP-15's display form of a name, keeping encoded labels. The root is `""`.
 *
 * @internal
 */
export const beautify = (name: string): Result.Result<string, InputError.InputError> => {
  if (name === "") return Result.succeed("")

  return Result.try({
    try: () => eachRun(name, ens_beautify),
    catch: (cause) => invalidName(name, { cause })
  })
}

/**
 * The namehash of a name, after normalizing it.
 *
 * @internal
 */
export const namehash = (name: string, context?: EnsforgeError.Context): Result.Result<Hex, InputError.InputError> =>
  Result.map(normalize(name, context), viemNamehash)

/**
 * The labelhash of one label, after normalizing it; an encoded label is its own hash.
 *
 * @internal
 */
export const labelhash = (
  label: string,
  context?: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> => {
  if (encodedLabel.test(label)) return Result.succeed(viemLabelhash(label))

  return Result.flatMap(normalize(label, context), (normalized) =>
    normalized === "" || Str.includes(".")(normalized)
      ? Result.fail(invalidName(label, { detail: "a label is one non-empty segment of a name" }, context))
      : Result.succeed(viemLabelhash(normalized)))
}
