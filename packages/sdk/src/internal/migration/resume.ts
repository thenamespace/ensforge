import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Migration from "../../Migration.ts"
import { sameAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { partsOf } from "../name/parts.ts"
import { discoverSubnames } from "./discover.ts"
import type { Context, Contribution, Inspection } from "./model.ts"
import { planRecreation } from "./subnames.ts"
import { isCertifiedWrapperRegistry } from "./wrapperRegistry.ts"

/**
 * The subnames of `name` still to register after an interrupted migration: those whose direct subname of `name` is
 * still on ENSv1, with everything below it. A direct subname already on ENSv2 was registered with its own subnames
 * before the transfer.
 *
 * @internal
 */
export const remainingSubnames = (
  name: string,
  subnames: ReadonlyArray<string>,
  onEnsV1: (direct: string) => boolean
): ReadonlyArray<string> => {
  const suffix = `.${name}`
  const full = Arr.map(subnames, (input) => {
    const lowered = Str.toLowerCase(input)

    return Str.endsWith(suffix)(lowered) ? lowered : `${lowered}${suffix}`
  })

  return Arr.filter(full, (subname) => onEnsV1(directOf(name, subname)))
}

// The direct subname of `name` that `subname` is below, or is.
const directOf = (name: string, subname: string): string => {
  const labels = Str.split(".")(Str.slice(0, -(name.length + 1))(subname))

  return `${Arr.lastNonEmpty(labels)}.${name}`
}

/**
 * What an interrupted migration left undone for a name already on ENSv2 (L27, 061): only the registrations in a
 * locked name's WrapperRegistry, which follow the transfer, each checked against the chain so a second resume plans
 * nothing. Records left on PublicResolverV2 and managers are the resolver and manager planners' share. For another
 * owner than the signer nothing is left: every step after the transfer is the new owner's.
 *
 * @internal
 */
export const planResumed = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  input: Migration.NameInput
): Effect.fn.Return<Contribution, EnsforgeError.EnsforgeError> {
  const { state } = inspection.loaded
  const owner = state.owner ?? context.signer
  const expectation = {
    name: state.name,
    owner,
    resolver: state.resolver,
    subregistry: state.subregistry,
    records: undefined,
    subnames: []
  }
  const nothing: Contribution = { parts: [], deploys: [], warnings: [], leftBehind: [], expectation }
  const subregistry = state.subregistry
  if (!sameAddress(state.owner, context.signer) || subregistry === null) return nothing
  if (!(yield* isCertifiedWrapperRegistry(context.reader, state.name, subregistry))) return nothing

  const listed = typeof input === "string" ? undefined : input.subnames
  const subnames = listed ?? (yield* discoverSubnames(context.reader, state.name)) ?? []
  const direct = Arr.dedupe(
    Arr.map(remainingSubnames(state.name, subnames, () => true), (subname) => directOf(state.name, subname))
  )
  const loaded = yield* Effect.forEach(direct, (name) => load(context.reader, partsOf(name)), {
    concurrency: "unbounded"
  })
  const onEnsV1 = new Set(
    Arr.filter(direct, (_, index) => loaded[index]?.kind === "v1-wrapped" || loaded[index]?.kind === "v1-unwrapped")
  )
  const remaining = remainingSubnames(state.name, subnames, (name) => onEnsV1.has(name))
  if (remaining.length === 0) return nothing

  // After the transfer the NameWrapper token sits in the Graveyard and its fuses no longer read as locked; the certified
  // WrapperRegistry is what says the name migrated locked.
  const recreation = yield* planRecreation(context, { ...inspection, locked: true }, {
    name: state.name,
    subnames: remaining
  })

  return { ...recreation, expectation: { ...expectation, ...recreation.expectation } }
})
