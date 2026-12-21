import * as Effect from "effect/Effect"
import type { Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { loadCoder } from "./coders.ts"
import { decodeAddress as decodeWith, encodeAddress as encodeWith } from "./coinType.ts"

/**
 * An address as address-record bytes, loading the coin's codec when it needs one.
 *
 * @internal
 */
export const encodeAddress = (
  coinType: bigint,
  address: string,
  context?: EnsforgeError.Context
): Effect.Effect<Hex, InputError.InputError> =>
  Effect.flatMap(loadCoder(coinType), (coder) => Effect.fromResult(encodeWith(coinType, address, coder, context)))

/**
 * Address-record bytes as an address, loading the coin's codec when it needs one.
 *
 * @internal
 */
export const decodeAddress = (
  coinType: bigint,
  data: Hex,
  context?: EnsforgeError.Context
): Effect.Effect<string | null, InputError.InputError> =>
  Effect.flatMap(loadCoder(coinType), (coder) => Effect.fromResult(decodeWith(coinType, data, coder, context)))
