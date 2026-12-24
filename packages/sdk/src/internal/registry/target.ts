import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Registry from "../../Registry.ts"
import { requireAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireLanded } from "../plan/earlier.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The registry a target names: the one given, or a name's subregistry, which holds its children. `null` when the name
 * has none. Exactly one of `name` and `registry` is given, which the types say and this checks for JavaScript callers.
 *
 * @internal
 */
export const findRegistry = Effect.fnUntraced(function*(
  reader: Reader,
  target: Registry.Target
): Effect.fn.Return<Address | null, EnsforgeError.EnsforgeError> {
  const { name, registry } = target as { readonly name?: string | undefined; readonly registry?: string | undefined }
  if ((name === undefined) === (registry === undefined)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "options",
        detail: "pass exactly one of `name` and `registry`"
      }),
      ...reader.context
    })
  }
  if (registry !== undefined) return yield* Effect.fromResult(requireAddress(registry, "registry", reader.context))

  const parts = yield* Effect.fromResult(toParts(name as string, reader.context))
  const { state } = yield* load({ ...reader, context: { ...reader.context, ensName: parts.name } }, parts)
  if (state.subregistry !== null) yield* requireLanded(reader, state.subregistry)

  return state.subregistry
})

/**
 * {@link findRegistry}, failing with `RegistryNotFound` when the name has no subregistry.
 *
 * @internal
 */
export const requireRegistry = (
  reader: Reader,
  target: Registry.Target
): Effect.Effect<Address, EnsforgeError.EnsforgeError> =>
  Effect.flatMap(findRegistry(reader, target), (registry) =>
    registry === null
      ? Effect.fail(
        new NameError.NameError({
          reason: new NameError.RegistryNotFound({
            detail: "the name has no subregistry; `Registry.deploy({ attachTo })` creates one"
          }),
          ...reader.context
        })
      )
      : Effect.succeed(registry))
