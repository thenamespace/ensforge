import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { load } from "../name/load.ts"
import { partsOf } from "../name/parts.ts"
import { requireLanded } from "../plan/earlier.ts"
import { readRecordCopy } from "../records/copy.ts"
import { addressSetters, writesRecords } from "../resolver/plannedRecords.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * How to tell whether a name resolves back to an address once the earlier writes of the same send land, which the
 * Universal Resolver does not see yet. `undefined` when it answers as well as before.
 *
 * **Details**
 *
 * - The name gets another resolver: its address there, read from the resolver itself. One the send deploys has nothing
 *   to read yet: `PlanStale`.
 * - Its addresses change: they are not read, so with `ensureForward` it counts as not resolving back, and the write sets
 *   the address again.
 *
 * @internal
 */
export const plannedForward = Effect.fnUntraced(function*(
  reader: Reader,
  name: string,
  ensureForward: boolean
): Effect.fn.Return<
  ((address: Address, coinType: bigint) => Effect.Effect<boolean, EnsforgeError.EnsforgeError>) | undefined,
  EnsforgeError.EnsforgeError
> {
  const parts = partsOf(name)
  const { planned, state } = yield* load(reader, parts)
  const { resolver } = state
  if (resolver !== null && writesRecords(reader, resolver, parts, addressSetters)) {
    return ensureForward ? () => Effect.succeed(false) : undefined
  }
  if (planned.resolver === undefined) return undefined
  if (resolver === null) return () => Effect.succeed(false)

  yield* requireLanded(reader, resolver)

  return (address, coinType) =>
    Effect.map(
      readRecordCopy(reader, resolver, parts, {
        texts: [],
        coinTypes: [coinType],
        contentHash: false,
        abi: false,
        interfaces: [],
        data: [],
        nameRecord: false,
        probe: false
      }),
      ({ changes }) => {
        const found = changes.addresses?.[String(coinType)]

        return typeof found === "string" && isAddressEqual(found as Address, address)
      }
    )
})
