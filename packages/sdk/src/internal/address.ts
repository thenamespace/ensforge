import { type Address, isAddressEqual, zeroAddress } from "viem"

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
