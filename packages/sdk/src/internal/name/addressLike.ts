import { base58UncheckedDecode } from "@ensdomains/address-encoder/utils"
import * as Arr from "effect/Array"
import * as Str from "effect/String"

// Half an EVM address is enough: a shortened one keeps the start and the end people check.
const evmLike = /^0x[0-9a-f]{20,}$/u
const bech32Like = /^bc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{36,62}$/u
// Base58 has no `0`, and a 32-byte key spells out in at most 44 characters.
const lowercaseBase58 = /^[1-9a-z]{1,44}$/u
// Base58 has no `I`, `O` or `l`: these are the letters that have a capital in it.
const capitalizable = /[a-hj-np-z]/gu
const solanaBytes = 32
const bitcoinLegacyBytes = 25

// ENS lowercases names, so the label may be any casing of an address. Capitals sort first in base58: all capitals
// spell the smallest number the label can stand for, and all lowercase the largest.
const canDecodeTo = (label: string, bytes: number): boolean =>
  base58UncheckedDecode(label.replace(capitalizable, Str.toUpperCase)).length <= bytes
  && bytes <= base58UncheckedDecode(Str.replaceAll("l", "L")(label)).length

const isAddressLike = (label: string): boolean =>
  evmLike.test(label) || bech32Like.test(label)
  || (lowercaseBase58.test(label)
    && (canDecodeTo(label, solanaBytes) || (/^[13]/u.test(label) && canDecodeTo(label, bitcoinLegacyBytes))))

/**
 * Whether a label of the name reads like an EVM, Bitcoin or Solana address.
 *
 * @internal
 */
export const looksLikeAddress = (name: string): boolean =>
  Arr.some(Str.split(".")(Str.toLowerCase(name)), isAddressLike)
