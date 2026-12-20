import * as Effect from "effect/Effect"
import { type Address, getAddress, sliceHex, zeroHash } from "viem"
import { getStorageAt } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { blockOf, type Reader } from "./reader.ts"

// ERC-1967's implementation slot: `bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1)`.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/**
 * The implementation an ERC-1967 proxy runs; `null` when `address` is not one.
 *
 * @internal
 */
export const implementationOf = (
  reader: Reader,
  address: Address
): Effect.Effect<Address | null, EnsforgeError.EnsforgeError> =>
  Effect.tryPromise({
    try: () => getStorageAt(reader.client, { address, slot: implementationSlot, ...blockOf(reader) }),
    catch: (cause) => fromViem(cause, { ...reader.context, contract: address, functionName: "eth_getStorageAt" })
  }).pipe(Effect.map((word) => nonZero(getAddress(sliceHex(word ?? zeroHash, 12)))))
