import * as Arbitrary from "effect/Arbitrary"
import * as Schema from "effect/Schema"
import { type Address, bytesToHex, getAddress, type Hex, zeroAddress } from "viem"

/**
 * `size` random bytes as hex.
 *
 * @internal
 */
export const bytes = (size: number): Arbitrary.Arbitrary<Hex> =>
  Arbitrary.map(Arbitrary.schema(Schema.Uint8Array.check(Schema.isBetweenLength(size, size))), bytesToHex)

/**
 * A checksummed address.
 *
 * @internal
 */
export const address: Arbitrary.Arbitrary<Address> = Arbitrary.map(bytes(20), getAddress)

/**
 * An address other than the zero address: one that can hold a name.
 *
 * @internal
 */
export const holder: Arbitrary.Arbitrary<Address> = Arbitrary.filter(address, (value) => value !== zeroAddress)

/**
 * A 32-byte word.
 *
 * @internal
 */
export const bytes32: Arbitrary.Arbitrary<Hex> = bytes(32)

/**
 * An unsigned integer of `bits` bits, up to its maximum.
 *
 * @internal
 */
export const uint = (bits: number): Arbitrary.Arbitrary<bigint> =>
  Arbitrary.schema(Schema.BigInt.check(Schema.isBetweenBigInt({ minimum: 0n, maximum: 2n ** BigInt(bits) - 1n })))

/**
 * An integer from `minimum` to `maximum`.
 *
 * @internal
 */
export const int = (minimum: number, maximum: number): Arbitrary.Arbitrary<number> =>
  Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum, maximum })))

/**
 * A subset of `items`, in their order.
 *
 * @internal
 */
export const subsetOf = <A>(items: ReadonlyArray<A>): Arbitrary.Arbitrary<Array<A>> =>
  Arbitrary.map(
    Arbitrary.array(Arbitrary.schema(Schema.Boolean), { minLength: items.length, maxLength: items.length }),
    (keep) => items.filter((_, index) => keep[index] === true)
  )
