import { type Hex, keccak256, labelhash, stringToHex } from "viem"

/**
 * The commitment secret of `name`'s registration, the same on every build.
 *
 * @internal
 */
export const secretFor = (name: string): Hex => keccak256(stringToHex(`ensforge-fixture:${name}`))

/**
 * The ERC-721 token ID of an ENSv1 `.eth` label, and the label ID ENSv2 registries take.
 *
 * @internal
 */
export const labelId = (label: string): bigint => BigInt(labelhash(label))
