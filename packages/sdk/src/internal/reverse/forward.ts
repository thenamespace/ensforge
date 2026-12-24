import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { partsOf } from "../name/parts.ts"
import { plan } from "../records/plan.ts"
import { resolveCalls } from "../records/resolve.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Whether the normalized `name` resolves back to `address` for `coinType`: its own address for the chain, or the
 * default EVM address its resolver falls back to (ENSIP-19). It is read where the name lives, so an L2 namespace's
 * name is read on its L2 when the client reaches it. A name without a resolver or address does not resolve back; a
 * lookup that fails says neither, so it fails.
 *
 * @internal
 */
export const resolvesBack = Effect.fnUntraced(function*(
  reader: Reader,
  name: string,
  address: Address,
  coinType: bigint
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const parts = partsOf(name)
  const planned = yield* plan(parts.node, { addresses: [coinType] }, reader.context)
  const { results } = yield* resolveCalls(reader, parts, planned.calls, false)
  const resolved = (yield* planned.assemble(results, true)).addresses?.[String(coinType)]

  return resolved !== undefined && resolved !== null && isAddressEqual(resolved as Address, address)
})
