import { Name } from "@ensforge/sdk"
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

// Lowercase and uppercase ASCII, digits, hyphens, Latin letters with marks, Greek, Han and emoji: names users type,
// including ones normalization changes.
const characters = [..."abcxyzABZ019-_", ..."éüßΣαω", ..."日本名", ..."😀🚀"]

/**
 * A label ENSIP-15 accepts, often one normalization changes.
 *
 * @internal
 */
export const label: Arbitrary.Arbitrary<string> = Arbitrary.array(
  Arbitrary.schema(Schema.Literals(characters)),
  { minLength: 1, maxLength: 12 }
).pipe(
  Arbitrary.map((chars) => chars.join("")),
  Arbitrary.filter(Name.isValid)
)

/**
 * A name of one to four labels.
 *
 * @internal
 */
export const name: Arbitrary.Arbitrary<string> = Arbitrary.array(label, { minLength: 1, maxLength: 4 }).pipe(
  Arbitrary.map((labels) => labels.join(".")),
  Arbitrary.filter(Name.isValid)
)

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
