import * as Arr from "effect/Array"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { bytesToString, type Hex, hexToBytes } from "viem"

import * as GatewayError from "../../GatewayError.ts"

/**
 * The DNS record types ensforge reads.
 *
 * @internal
 */
export const RecordType = { txt: 16, ds: 43, dnskey: 48 } as const

/**
 * One resource record in DNS wire format (RFC 1035), its owner name in lowercase.
 *
 * @internal
 */
export interface ResourceRecord {
  readonly name: string
  readonly type: number
  readonly data: Uint8Array
}

/**
 * The RRSIG fields of a signed RRSet that ensforge reads (RFC 4034), and the records it signs.
 *
 * @internal
 */
export interface SignedSet {
  readonly typeCovered: number
  readonly algorithm: number
  readonly expiration: number
  readonly inception: number
  readonly keyTag: number
  /** The signer's name in lowercase, `""` for the root. */
  readonly signer: string
  readonly records: ReadonlyArray<ResourceRecord>
}

// The URL is the gateway's, so the caller adds it.
const malformed = (): Result.Result<never, GatewayError.GatewayResponseInvalid> =>
  Result.fail(new GatewayError.GatewayResponseInvalid({ detail: "malformed DNS wire data" }))

const uint16 = (bytes: Uint8Array, offset: number): Result.Result<number, GatewayError.GatewayResponseInvalid> =>
  offset + 2 > bytes.length ? malformed() : Result.succeed(((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0))

const uint32 = (bytes: Uint8Array, offset: number): Result.Result<number, GatewayError.GatewayResponseInvalid> =>
  Result.flatMap(uint16(bytes, offset), (high) => Result.map(uint16(bytes, offset + 2), (low) => high * 0x10000 + low))

// Signed RRSets are canonical (RFC 4034 §6.2), so their names are never compressed.
const readName = (
  bytes: Uint8Array,
  start: number
): Result.Result<readonly [string, number], GatewayError.GatewayResponseInvalid> => {
  const labels: Array<string> = []
  let offset = start
  for (;;) {
    const length = bytes[offset]
    if (length === undefined || length > 63) return malformed()

    offset += 1
    if (length === 0) return Result.succeed([Arr.join(labels, "."), offset])
    if (offset + length > bytes.length) return malformed()

    labels.push(Str.toLowerCase(bytesToString(bytes.subarray(offset, offset + length))))
    offset += length
  }
}

// Resource records in wire format from `start` to the end of `bytes`.
const readRecords = (
  bytes: Uint8Array,
  start: number
): Result.Result<ReadonlyArray<ResourceRecord>, GatewayError.GatewayResponseInvalid> =>
  Result.gen(function*() {
    const records: Array<ResourceRecord> = []
    let offset = start
    while (offset < bytes.length) {
      const [name, end] = yield* readName(bytes, offset)
      // TYPE (2), CLASS (2), TTL (4), then RDLENGTH (2) and the data.
      const type = yield* uint16(bytes, end)
      const length = yield* uint16(bytes, end + 8)
      const dataStart = end + 10
      if (dataStart + length > bytes.length) return yield* malformed()

      records.push({ name, type, data: bytes.subarray(dataStart, dataStart + length) })
      offset = dataStart + length
    }

    return records
  })

/**
 * Parses resource records in wire format laid end to end, such as the DNSSEC oracle's trust anchors. Fails with
 * `GatewayResponseInvalid` on malformed data.
 *
 * @internal
 */
export const parseRecords = (
  data: Hex
): Result.Result<ReadonlyArray<ResourceRecord>, GatewayError.GatewayResponseInvalid> => readRecords(hexToBytes(data), 0)

/**
 * Parses the `rrset` of a signed RRSet, as `DNSSECImpl.verifyRRSet` takes it: the RRSIG header without its signature,
 * then the records it signs. Fails with `GatewayResponseInvalid` on malformed data.
 *
 * @internal
 */
export const parseSignedSet = (rrset: Hex): Result.Result<SignedSet, GatewayError.GatewayResponseInvalid> =>
  Result.gen(function*() {
    const bytes = hexToBytes(rrset)
    // RRSIG RDATA: type covered (2), algorithm (1), labels (1), original TTL (4), expiration (4), inception (4), key
    // tag (2), then the signer's name.
    const typeCovered = yield* uint16(bytes, 0)
    const algorithm = bytes[2] ?? 0
    const expiration = yield* uint32(bytes, 8)
    const inception = yield* uint32(bytes, 12)
    const keyTag = yield* uint16(bytes, 16)
    const [signer, offset] = yield* readName(bytes, 18)
    const records = yield* readRecords(bytes, offset)

    return { typeCovered, algorithm, expiration, inception, keyTag, signer, records }
  })

/**
 * A DS record's fields (RFC 4034 §5.1): the key tag and algorithm of the DNSKEY it names, and its digest type.
 *
 * @internal
 */
export const parseDs = (
  data: Uint8Array
): Result.Result<
  { readonly keyTag: number; readonly algorithm: number; readonly digestType: number },
  GatewayError.GatewayResponseInvalid
> =>
  data.length < 4
    ? malformed()
    : Result.map(uint16(data, 0), (keyTag) => ({ keyTag, algorithm: data[2] ?? 0, digestType: data[3] ?? 0 }))

/**
 * A DNSKEY record's fields (RFC 4034 §2.1) and its key tag (appendix B).
 *
 * @internal
 */
export const parseDnskey = (
  data: Uint8Array
): Result.Result<
  { readonly keyTag: number; readonly flags: number; readonly algorithm: number },
  GatewayError.GatewayResponseInvalid
> => {
  if (data.length < 4) return malformed()

  const sum = data.reduce((total, byte, index) => total + (index % 2 === 0 ? byte << 8 : byte), 0)

  return Result.map(uint16(data, 0), (flags) => ({
    keyTag: (sum + (sum >> 16)) & 0xffff,
    flags,
    algorithm: data[3] ?? 0
  }))
}

/**
 * The character-strings of a TXT record's data (RFC 1035 §3.3.14): DNS splits a value over 255 bytes into several.
 * Fails with `GatewayResponseInvalid` on malformed data.
 *
 * @internal
 */
export const txtStrings = (
  data: Uint8Array
): Result.Result<ReadonlyArray<string>, GatewayError.GatewayResponseInvalid> => {
  const strings: Array<string> = []
  let offset = 0
  while (offset < data.length) {
    const length = data[offset] ?? 0
    if (offset + 1 + length > data.length) return malformed()

    strings.push(bytesToString(data.subarray(offset + 1, offset + 1 + length)))
    offset += 1 + length
  }

  return Result.succeed(strings)
}
