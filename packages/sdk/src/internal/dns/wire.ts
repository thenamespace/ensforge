import * as Arr from "effect/Array"
import * as Str from "effect/String"
import { bytesToString, type Hex, hexToBytes } from "viem"

/**
 * The DNS record types ensforge reads.
 *
 * @internal
 */
export const RecordType = { txt: 16 } as const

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
  readonly expiration: number
  readonly inception: number
  readonly records: ReadonlyArray<ResourceRecord>
}

const malformed = () => new Error("Malformed DNS wire data.")

const uint16 = (bytes: Uint8Array, offset: number): number => {
  if (offset + 2 > bytes.length) throw malformed()

  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0)
}

const uint32 = (bytes: Uint8Array, offset: number): number =>
  uint16(bytes, offset) * 0x10000 + uint16(bytes, offset + 2)

// Signed RRSets are canonical (RFC 4034 §6.2), so their names are never compressed.
const readName = (bytes: Uint8Array, start: number): readonly [string, number] => {
  const labels: Array<string> = []
  let offset = start
  for (;;) {
    const length = bytes[offset]
    if (length === undefined || length > 63) throw malformed()

    offset += 1
    if (length === 0) return [Arr.join(labels, "."), offset]
    if (offset + length > bytes.length) throw malformed()

    labels.push(Str.toLowerCase(bytesToString(bytes.subarray(offset, offset + length))))
    offset += length
  }
}

/**
 * Parses the `rrset` of a signed RRSet, as `DNSSECImpl.verifyRRSet` takes it: the RRSIG header without its signature,
 * then the records it signs. Throws on malformed data.
 *
 * @internal
 */
export const parseSignedSet = (rrset: Hex): SignedSet => {
  const bytes = hexToBytes(rrset)
  // RRSIG RDATA: type covered (2), algorithm (1), labels (1), original TTL (4), expiration (4), inception (4), key
  // tag (2), then the signer's name.
  const typeCovered = uint16(bytes, 0)
  const expiration = uint32(bytes, 8)
  const inception = uint32(bytes, 12)
  let [, offset] = readName(bytes, 18)

  const records: Array<ResourceRecord> = []
  while (offset < bytes.length) {
    const [name, end] = readName(bytes, offset)
    // TYPE (2), CLASS (2), TTL (4), then RDLENGTH (2) and the data.
    const type = uint16(bytes, end)
    const length = uint16(bytes, end + 8)
    const dataStart = end + 10
    if (dataStart + length > bytes.length) throw malformed()

    records.push({ name, type, data: bytes.subarray(dataStart, dataStart + length) })
    offset = dataStart + length
  }

  return { typeCovered, expiration, inception, records }
}

/**
 * The character-strings of a TXT record's data (RFC 1035 §3.3.14): DNS splits a value over 255 bytes into several.
 * Throws on malformed data.
 *
 * @internal
 */
export const txtStrings = (data: Uint8Array): ReadonlyArray<string> => {
  const strings: Array<string> = []
  let offset = 0
  while (offset < data.length) {
    const length = data[offset] ?? 0
    if (offset + 1 + length > data.length) throw malformed()

    strings.push(bytesToString(data.subarray(offset + 1, offset + 1 + length)))
    offset += 1 + length
  }

  return strings
}
