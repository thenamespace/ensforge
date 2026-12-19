import { Abis } from "@ensforge/contracts"
import { bytesToHex, concatBytes, encodeFunctionResult, type Hex, hexToBytes, numberToBytes, stringToBytes } from "viem"

// DNSSEC proofs the devnet's oracle accepts: its trust anchor is a root DS for key tag 1278 with DummyAlgorithm (253)
// and DummyDigest (253), which check no signatures. The records still have to be well formed (RFC 4034 wire format,
// as `DNSSECImpl` reads it).

const algorithm = 253
const anchorKeyTag = 1278

/**
 * The DNS record types the proofs use.
 *
 * @internal
 */
export const RecordType = { txt: 16, rrsig: 46, dnskey: 48 } as const

const u8 = (value: number) => numberToBytes(value, { size: 1 })
const u16 = (value: number) => numberToBytes(value, { size: 2 })
const u32 = (value: number) => numberToBytes(value, { size: 4 })

const labelsOf = (name: string) => name.split(".").filter((label) => label !== "")

/** A name in DNS wire format, lower-cased as canonical RRSets are. */
const wireName = (name: string) =>
  concatBytes([
    ...labelsOf(name).map((label) => {
      const bytes = stringToBytes(label.toLowerCase())

      return concatBytes([u8(bytes.length), bytes])
    }),
    u8(0)
  ])

const record = (name: string, recordType: number, rdata: Uint8Array, dnsClass = 1) =>
  concatBytes([wireName(name), u16(recordType), u16(dnsClass), u32(3600), u16(rdata.length), rdata])

/**
 * Ways to break a proven record set, to raise each of the oracle's errors.
 *
 * @internal
 */
export interface Tampering {
  readonly keyTag?: number | undefined
  readonly labels?: number | undefined
  readonly signer?: string | undefined
  /** The type the signature claims to cover. */
  readonly covered?: number | undefined
  /** The records' class (1 is IN). */
  readonly dnsClass?: number | undefined
  /** Each record's owner name, by position, when it differs from the signed name. */
  readonly recordNames?: ReadonlyArray<string> | undefined
  readonly expiration?: number | undefined
}

/** One RRSet as `DNSSECImpl.verifyRRSet` takes it: the RRSIG's fields without the signature, then the records. */
const signedSet = (options: {
  readonly name: string
  readonly covered: number
  readonly records: ReadonlyArray<Uint8Array>
  readonly inception: number
  readonly expiration: number
  readonly keyTag?: number | undefined
  readonly labels?: number | undefined
  readonly signer?: string | undefined
}) => ({
  rrset: bytesToHex(
    concatBytes([
      u16(options.covered),
      u8(algorithm),
      u8(options.labels ?? labelsOf(options.name).length),
      u32(3600),
      u32(options.expiration),
      u32(options.inception),
      u16(options.keyTag ?? anchorKeyTag),
      wireName(options.signer ?? "."),
      ...options.records
    ])
  ),
  sig: "0x" as Hex
})

const dnskey = (flags: number, key: Hex) => concatBytes([u16(flags), u8(3), u8(algorithm), hexToBytes(key)])

/**
 * A DNSSEC proof that `owner` holds one TXT record per text in `texts`, signed at `inception` (Unix seconds) and valid
 * for 28 days, unless `tampered`: the root's keys, signed by the anchor's, then the TXT set. Texts over 255 bytes are
 * split into several character-strings, as DNS stores them.
 *
 * @internal
 */
export const txtProof = (
  owner: string,
  texts: ReadonlyArray<string>,
  inception: number,
  tampered: Tampering = {}
): ReadonlyArray<{ readonly rrset: Hex; readonly sig: Hex }> => {
  const window = { inception, expiration: inception + 28 * 86_400 }
  const rootKeys = signedSet({
    name: ".",
    covered: RecordType.dnskey,
    records: [
      record(".", RecordType.dnskey, dnskey(0, "0x0000")),
      record(".", RecordType.dnskey, dnskey(0, "0x1112")),
      // A secure entry point (flags 0x0101), the key the anchor's DS names.
      record(".", RecordType.dnskey, dnskey(0x0101, "0x0000"))
    ],
    ...window
  })
  const txt = signedSet({
    name: owner,
    covered: tampered.covered ?? RecordType.txt,
    records: texts.map((text, index) => {
      const bytes = stringToBytes(text)
      const strings = Array.from(
        { length: Math.max(1, Math.ceil(bytes.length / 255)) },
        (_, i) => bytes.subarray(i * 255, (i + 1) * 255)
      )

      return record(
        tampered.recordNames?.[index] ?? owner,
        RecordType.txt,
        concatBytes(strings.flatMap((string) => [u8(string.length), string])),
        tampered.dnsClass
      )
    }),
    ...window,
    expiration: tampered.expiration ?? window.expiration,
    keyTag: tampered.keyTag,
    labels: tampered.labels,
    signer: tampered.signer
  })

  return [rootKeys, txt]
}

/**
 * The ENSIP-17 DNSSEC gateway's answer (`IDNSGateway.resolve`) for `proof`.
 *
 * @internal
 */
export const gatewayAnswer = (proof: ReturnType<typeof txtProof>): Hex =>
  encodeFunctionResult({ abi: Abis.shared.dnssecGateway, functionName: "resolve", result: proof })
