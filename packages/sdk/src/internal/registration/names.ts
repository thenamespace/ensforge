import * as Arr from "effect/Array"
import * as Result from "effect/Result"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import { invalidName } from "../name/normalize.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"

/**
 * The `.eth` second-level names of a registration or renewal, normalized and without duplicates, and a
 * `NAME_NORMALIZED` warning for inputs normalization changed (L8, L33): the plan writes the normalized label, so a
 * user who typed another form should see it.
 *
 * @internal
 */
export const ethNames = (
  input: string | ReadonlyArray<string>,
  context: EnsforgeError.Context
): Result.Result<
  { readonly names: Arr.NonEmptyReadonlyArray<Parts>; readonly warnings: ReadonlyArray<Plan.Warning> },
  InputError.InputError
> => {
  const inputs = typeof input === "string" ? [input] : input

  return Result.flatMap(
    Result.all(
      Arr.map(
        inputs,
        (name) =>
          Result.flatMap(
            toParts(name, context),
            (parts) =>
              parts.isEth2ld && !parts.encodedLabel ? Result.succeed(parts) : Result.fail(
                invalidName(name, {
                  detail:
                    "only `.eth` second-level names such as `alice.eth` are registered; subnames have their own writes"
                }, context)
              )
          )
      )
    ),
    (parsed) => {
      const names = Arr.dedupeWith(parsed, (a, b) => a.name === b.name)
      if (!Arr.isArrayNonEmpty(names)) {
        return Result.fail(invalidName(input, { detail: "no names were given" }, context))
      }

      const changed = Arr.filter(inputs, (raw) => !names.some((parts) => parts.name === raw))

      return Result.succeed({
        names,
        warnings: changed.length === 0 ? [] : [{
          code: "NAME_NORMALIZED",
          message: `${Arr.join(changed, ", ")} changed when normalized; the plan uses ${
            Arr.join(Arr.map(names, (parts) => parts.name), ", ")
          }`
        }]
      })
    }
  )
}
