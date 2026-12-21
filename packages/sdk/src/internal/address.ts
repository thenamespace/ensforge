import * as Result from "effect/Result"
import { type Address, getAddress, isAddress, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as InputError from "../InputError.ts"

/**
 * `address`, or `null` for none: ENS contracts store the zero address for "unset".
 *
 * @internal
 */
export const nonZero = (address: Address | null | undefined): Address | null =>
  address === undefined || address === null || isAddressEqual(address, zeroAddress) ? null : address

/**
 * Whether `address` is one of `addresses`, ignoring the ones a deployment leaves out.
 *
 * @internal
 */
export const isOneOf = (address: Address, addresses: ReadonlyArray<Address | undefined>): boolean =>
  addresses.some((candidate) => candidate !== undefined && isAddressEqual(candidate, address))

/**
 * Whether `address` is `other`; no address is never anyone.
 *
 * @internal
 */
export const sameAddress = (address: Address | null | undefined, other: Address): boolean =>
  address !== undefined && address !== null && isAddressEqual(address, other)

/**
 * `input` as a checksummed address, or `InvalidAddress` naming the option it came from.
 *
 * @internal
 */
export const requireAddress = (
  input: string,
  argument: string,
  context: EnsforgeError.Context
): Result.Result<Address, InputError.InputError> =>
  isAddress(input) ? Result.succeed(getAddress(input)) : Result.fail(
    new InputError.InputError({
      reason: new InputError.InvalidAddress({ input, detail: `\`${argument}\` is not an address` }),
      ...context
    })
  )
