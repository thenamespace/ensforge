import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import type * as Resolver from "../../Resolver.ts"
import { load } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import type { Parts } from "../name/parts.ts"
import { parts as toParts } from "../name/parts.ts"
import { profileCopy } from "../records/profileCopy.ts"
import * as Reader from "../rpc/reader.ts"
import { describe } from "./describe.ts"

/**
 * The resolver a name's records are written on, and the reader that reaches it: the name's L2 for a name in an L2
 * namespace, the ENS chain otherwise. `resolver` is `null` when the name has none of its own.
 *
 * @internal
 */
export const ownResolver = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  parts: Parts
): Effect.fn.Return<
  { readonly reader: Reader.Reader; readonly resolver: Address | null },
  EnsforgeError.EnsforgeError
> {
  const loaded = yield* load(reader, parts)
  if (loaded.kind !== "available" || (yield* l2LocationOf(reader, parts)) === null) {
    return { reader, resolver: loaded.state.resolver }
  }

  const { l2Target } = yield* Effect.promise(() => import("../namespace/l2Write.ts"))
  const l2 = yield* l2Target(reader, parts)

  return l2 === null ? { reader, resolver: loaded.state.resolver } : { reader: l2.reader, resolver: l2.state.resolver }
})

/**
 * `profileCopy`, which also knows whether `resolver` may serve records no read sees: an ENSIP-10 or DNS resolver
 * answers through `resolve`, often from a gateway, so its keys are not all on chain. Such a copy is never complete.
 */
const copyOf = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  resolver: Address,
  parts: Parts,
  to?: Address
) {
  const { copy, description } = yield* Effect.all({
    copy: profileCopy(reader, resolver, parts, to),
    description: describe(reader, resolver, parts.node)
  }, { concurrency: "unbounded" })
  const offchain = description.kind === "extended" || description.kind === "dns"

  return { ...copy, offchain, complete: copy.complete && !offchain }
})

/** @internal */
export const getRecordCopy = Effect.fn("Resolver.getRecordCopy")(function*(
  ens: Ensforge.Ensforge,
  options: Resolver.getRecordCopy.Parameters
): Effect.fn.Return<Resolver.RecordCopy, EnsforgeError.EnsforgeError> {
  const context = { operation: "Resolver.getRecordCopy", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  const own = yield* ownResolver(reader, parts)
  if (own.resolver === null) return { resolver: null, records: {}, notCopied: [], complete: true }

  const copy = yield* copyOf(own.reader, own.resolver, parts)

  return { resolver: own.resolver, records: copy.records, notCopied: copy.notCopied, complete: copy.complete }
})

/**
 * The records `Resolver.set` copies from a name's current resolver, failing closed with `RecordsUnknown` when the copy
 * would leave some behind: keys it cannot read (off-chain records) or carry over, or an indexer that lists none or not
 * every key. `allowIncompleteRecords` copies what can be read and warns about the rest.
 *
 * @internal
 */
export const recordsToCopy = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  { from, to }: { readonly from: Address; readonly to: Address },
  parts: Parts,
  allowIncompleteRecords: boolean
): Effect.fn.Return<
  { readonly records: Records.Changes; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> {
  const copy = yield* copyOf(reader, from, parts, to)
  const left = copy.notCopied
  if (!allowIncompleteRecords && (left.length > 0 || !copy.complete)) {
    return yield* new InputError.InputError({
      reason: new InputError.RecordsUnknown({
        detail: left.length > 0
          ? `${
            Arr.join(left, ", ")
          } cannot be copied from ${from}; pass \`allowIncompleteRecords\` to leave them behind`
          : copy.offchain
          ? `${from} may serve records off-chain, which cannot be read to copy; pass \`allowIncompleteRecords\` to copy those it holds`
          : !copy.listed
          ? "no indexer lists its record keys; configure one, or pass `allowIncompleteRecords` to copy the common keys"
          : "the indexer could not list every record key; pass `allowIncompleteRecords` to copy those it lists"
      }),
      ...reader.context,
      contract: from
    })
  }

  const warnings: Array<Plan.Warning> = []
  if (left.length > 0) {
    warnings.push({
      code: "RECORDS_NOT_COPIED",
      message: `${parts.name}'s ${Arr.join(left, ", ")} records are not copied; they stay on its old resolver ${from}.`
    })
  }
  if (!copy.complete) {
    warnings.push({
      code: "RECORDS_MAY_BE_INCOMPLETE",
      message: copy.offchain
        ? `${parts.name}'s resolver may serve records off-chain; only those it holds on chain are copied.`
        : !copy.listed
        ? `Only the common records of ${parts.name} are copied; any other stays on its old resolver ${from}.`
        : `The indexer could not list every record of ${parts.name}; check its new profile.`
    })
  }

  return { records: copy.records, warnings }
})
