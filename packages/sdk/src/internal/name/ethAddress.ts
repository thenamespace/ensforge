import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { checkLoaded } from "../permission/check.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { defaultRecordWarnings, readWriteTarget } from "../records/write/profiles.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Loaded } from "./load.ts"

/**
 * The write of `to` as a transferred name's ETH address on its current resolver (L29), sent while the sender still
 * controls the records. When the sender cannot write there, no call and `ETH_ADDRESS_NOT_SET` saying why: the
 * transfer goes ahead without it.
 *
 * @internal
 */
export const ethAddressCall = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  sender: Address | undefined,
  to: Address
): Effect.fn.Return<
  { readonly calls: ReadonlyArray<Plan.Call>; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> {
  const { parts } = loaded.data
  const skipped = (why: string) => ({
    calls: [],
    warnings: [{
      code: "ETH_ADDRESS_NOT_SET" as const,
      message: `The ETH address of ${parts.name} is not changed: ${why}.`
    }]
  })
  const resolver = loaded.state.resolver
  if (resolver === null) return skipped("it has no resolver")
  if (sender === undefined) return skipped("the sender is not known")

  const target = yield* readWriteTarget(reader, resolver, parts.node)
  if (!target.deployed || target.description.authorization === "none") {
    return skipped("its resolver takes no record writes")
  }
  const [check] = yield* checkLoaded(reader, loaded, sender, [{ record: "address", coinType: BigInt(60) }])
  if (check?._tag !== "Allowed") return skipped("the sender may not write its resolver")

  const calls = yield* recordCalls(parts, { addresses: { "60": to } }, { keying: target.keying }, reader.context)

  return {
    calls: [resolverCall(resolver, calls)],
    warnings: yield* defaultRecordWarnings(reader, resolver, parts, target)
  }
})
