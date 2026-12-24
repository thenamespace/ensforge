import { assert, describe, it } from "@effect/vitest"
import { ContentHash } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import { bytesToHex, type Hex, stringToHex, toHex } from "viem"

// ENSIP-7's IPFS example; the CIDv1 form is the same multihash.
const ipfsV0 = "QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4"
const ipfsV1 = "bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
const ipfsBytes = "0xe3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f"
const swarmHash = "d1de9994b4d039f6548d191eb26786769f580809256b4685ef316805265ea162"
const arweaveTx = "ys32Pt8uC7TrVxHdOLByOspfPEq2LO63wREHQIM9SJQ"
const onion3 = "p53lf57qovyuvwsc6xnrppyply3vtqm7l6pcobkmyqsiofyeznfu5uqd"
// ensjs 5.3's ADNL and TON Storage vectors.
const adnl = "61bd855da6c07e8d1c807e880c2a9a6272011cfc2b34b2e9de32cd37ff6f4ae5"
const bagId = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff"

const ipnsKey = "k51qzi5uqu5dihst24f3rp2ej4co9berxohfkxaenbq1wjty7nrd5e9xp4afx1"
const ipnsBytes = "0xe50101720024080112205cbd1cc86ac20d6640795809c2a185bb2504538a2de8076da5a6971b8acb4715"
const Digest = Schema.Uint8Array.check(Schema.isBetweenLength(32, 32))
// An empty value has no URI (`ar://`), so the bytes are never empty.
const Bytes = Schema.Uint8Array.check(Schema.isBetweenLength(1, 64))

const tagOf = <A, E extends { readonly reason: { readonly _tag: string } }>(result: Result.Result<A, E>) =>
  Result.isFailure(result) ? result.failure.reason._tag : undefined

describe("ContentHash", () => {
  it("encodes every protocol's URI", { meta: { cases: ["K22"] } }, () => {
    const cases = [
      [`ipfs://${ipfsV0}`, ipfsBytes],
      [`ipfs://${ipfsV1}`, ipfsBytes],
      [`bzz://${swarmHash}`, `0xe40101fa011b20${swarmHash}`],
      ["onion://zqktlwi4fecvo6ri", "0xbc037a716b746c776934666563766f367269"],
      [`onion3://${onion3}`, `0xbd03${Str.slice(2)(stringToHex(onion3))}`],
      [`ar://${arweaveTx}`, `0x90b2ca05${Buffer.from(arweaveTx, "base64url").toString("hex")}`],
      [`adnl://${adnl}`, `0x90b2da05${adnl}`],
      [`tonstorage://${bagId}`, `0x90b2de05${bagId}`],
      [`tonstorage://${Str.toUpperCase(bagId)}`, `0x90b2de05${bagId}`]
    ] as const
    for (const [uri, expected] of cases) assert.strictEqual(ContentHash.encodeUnsafe(uri), expected, uri)
  })

  // Vectors from @ensdomains/content-hash 3.2.1, which ensforge 1.2 used.
  it("normalizes CIDs and keys as content-hash 3 does", () => {
    const cases = [
      // A base58btc CIDv1, and base32 in any case, are the same CID.
      [
        "ipfs://zdj7WWeQ43G6JJvLWQWZpyHuAMq6uYWRjkBXFad11vE2LHhQ7",
        "0xe30101701220120f6af601d46e10b2d2e11ed71c55d25f3042c22501e41d1246e7a1e9d3d8ec"
      ],
      [`ipfs://b${Str.toUpperCase(ipfsV1.slice(1))}`, ipfsBytes],
      [
        "ipfs://bafkreidon73zkcrwdb5iafqtijxildoonbwnpv7dyd6ef3qdgads2jc4su",
        "0xe301015512206e6ff7950a36187a801613426e858dce686cd7d7e3c0fc42ee0330072d245c95"
      ],
      [`ipfs://${ipnsKey}`, `0xe3${ipnsBytes.slice(4)}`],
      // IPNS names become libp2p-key CIDv1s, whatever their form.
      [`ipns://${ipnsKey}`, ipnsBytes],
      [
        "ipns://12D3KooWEqbPDm4zKgrwz8B6qNYzRfBzaKe7LxbFHcmP2csXdV7q",
        "0xe50101720024080112204a9af5333c270ab7d3618cc131510f10cefaa58c4cb01163fbca0a2994a35f7c"
      ],
      [
        "ipns://QmWSHKjE3oQ8kBTbCmg2eVkp5XEVXjsBofzfa6Qfca3uYa",
        "0xe50101721220784ecc9ac6853731c84780b10741808913bc4489ce8cc6366b688d70a72c08b7"
      ],
      [
        "ipns://bafzaajaiaejcbzdibmxyzdjbnbd2qmvzt3cxbmsjqfiscmxpg3ypwphiwqsy",
        "0xe5010172002bb12639ddfcc580731dbc46d186291b458e97f56e551d812672c02f1a6029b160a1f951be1363e6da3ccb0c"
      ],
      [`bzz://0x${swarmHash}`, `0xe40101fa011b20${swarmHash}`],
      ["bzz://D1DE99", "0xe40101fa011b03d1de99"],
      [`ar://${arweaveTx}=`, "0x90b2ca05cacdf63edf2e0bb4eb5711dd38b0723aca5f3c4ab62ceeb7c1110740833d4894"],
      [
        "sia://CABAB_1Dt0FJsxqsu_J4TodNCbCGvtFf1Uys_3EgzOlTcg",
        "0x90b2c60508004007fd43b74149b31aacbbf2784e874d09b086bed15fd54cacff7120cce95372"
      ],
      ["onion://é→", "0xbc03c3a9e28692"]
    ] as const
    for (const [uri, expected] of cases) assert.strictEqual(ContentHash.encodeUnsafe(uri), expected, uri)
  })

  it("rejects URIs it cannot encode", () => {
    for (
      const uri of [
        "",
        "ipfs",
        "ipfs://",
        `IPFS://${ipfsV0}`,
        `swarm://${swarmHash}`,
        "https://x.com",
        "ipfs://nope",
        "ipfs://zQ",
        "ipfs://bafy",
        `ipfs://z${ipfsV0}`,
        `ipfs://B${ipfsV1.slice(1)}`,
        // A DNSLink domain, and an identity multihash too short for a key, are not IPNS keys.
        "ipns://app.uniswap.org",
        "ipns://Qm",
        "ar://!!",
        "ar://AB",
        "ar://A",
        "bzz://abc",
        "bzz://zz",
        "tonstorage://deadbeef",
        `tonstorage://${Str.repeat(64)("g")}`,
        `adnl://0x${adnl.slice(2)}`
      ]
    ) {
      assert.strictEqual(tagOf(ContentHash.encode(uri)), "InvalidContentHash", uri)
    }
  })

  it("decodes every protocol's record, and an empty one as null", { meta: { cases: ["K23"] } }, () => {
    const cases = [
      [ipfsBytes, "ipfs", ipfsV1],
      [`0xe40101fa011b20${swarmHash}`, "bzz", swarmHash],
      ["0xbc037a716b746c776934666563766f367269", "onion", "zqktlwi4fecvo6ri"],
      [
        "0xe50101720024080112205cbd1cc86ac20d6640795809c2a185bb2504538a2de8076da5a6971b8acb4715",
        "ipns",
        "k51qzi5uqu5dihst24f3rp2ej4co9berxohfkxaenbq1wjty7nrd5e9xp4afx1"
      ],
      [
        "0x90b2c60508004007fd43b74149b31aacbbf2784e874d09b086bed15fd54cacff7120cce95372",
        "sia",
        "CABAB_1Dt0FJsxqsu_J4TodNCbCGvtFf1Uys_3EgzOlTcg"
      ],
      [`0x90b2da05${adnl}`, "adnl", adnl],
      [`0x90b2de05${bagId}`, "tonstorage", bagId]
    ] as const
    for (const [data, protocol, value] of cases) {
      assert.deepStrictEqual(ContentHash.decodeUnsafe(data), { protocol, value, uri: `${protocol}://${value}` })
    }
    assert.isNull(ContentHash.decodeUnsafe("0x"))
  })

  it("decodes records as content-hash 3 does", () => {
    const digest = "29f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f"
    const cases = [
      // CIDv0 bytes read as CIDv1, and libp2p keys in base36.
      [`0xe3011220${digest}`, ipfsV1],
      [`0xe3${ipnsBytes.slice(4)}`, ipnsKey],
      [`0xe5011220${digest}`, "k2jmtxseqz46solsx2rmxavgbzp6ij1t1kiq1or8a00c2g9bx1for0gv"],
      [`0xe4011220${digest}`, digest],
      // Old IPNS records inline a name in an identity multihash: they read as that name.
      ["0xe501017200107777772e746f726e2e70726f6a656374", "www.torn.project"],
      ["0xbd03", ""],
      ["0x90b2ca05", ""]
    ] as const
    for (const [data, value] of cases) assert.strictEqual(ContentHash.decodeUnsafe(data)?.value, value, data)
  })

  it("rejects bytes that are no content hash", () => {
    const cases = [
      "0xff",
      "0x00",
      "0xe3",
      "0xe301",
      "0xe30101701220",
      "0xe3010070",
      "0xe3010270",
      "0xe30",
      "0xzz",
      `0x90b2e205${Str.repeat(32)("00")}`,
      `0x90b2de05${Str.repeat(31)("00")}`
    ] as const
    for (const data of cases) {
      assert.strictEqual(tagOf(ContentHash.decode(data)), "InvalidContentHash", data)
    }
  })

  // Base36 is quadratic: 100 KB of digest took 19 seconds.
  it("rejects an IPNS key longer than any real one", () => {
    const record = (length: number): Hex => {
      // A two-byte varint, for lengths of 128 to 16383.
      return `0xe501017200${toHex((length & 0x7f) | 0x80).slice(2)}${toHex(length >> 7, { size: 1 }).slice(2)}${
        "ab".repeat(length)
      }`
    }

    assert.strictEqual(ContentHash.decodeUnsafe(record(300))?.protocol, "ipns")
    assert.strictEqual(tagOf(ContentHash.decode(record(10_000))), "InvalidContentHash")
  })

  it.prop(
    "reads back the record of each protocol",
    { digest: Digest, bytes: Bytes, onion: Schema.String.check(Schema.isPattern(/^[a-z2-7]{1,62}$/u)) },
    ({ bytes, digest, onion }) => {
      const hex = bytesToHex(digest).slice(2)
      const records: ReadonlyArray<Hex> = [
        `0xe30101701220${hex}`,
        `0xe30101551220${hex}`,
        `0xe5010172002408011220${hex}`,
        `0xe40101fa011b20${hex}`,
        `0x90b2ca05${bytesToHex(bytes).slice(2)}`,
        `0x90b2c605${bytesToHex(bytes).slice(2)}`,
        `0xbd03${stringToHex(onion).slice(2)}`,
        `0x90b2da05${hex}`,
        `0x90b2de05${hex}`
      ]

      return records.every((data) => ContentHash.encodeUnsafe(ContentHash.decodeUnsafe(data)?.uri ?? "") === data)
    }
  )

  it("maps content URIs to gateway URLs, with the given gateways first", () => {
    assert.strictEqual(ContentHash.toGatewayUrl(`ipfs://${ipfsV1}`), `https://ipfs.io/ipfs/${ipfsV1}`)
    assert.strictEqual(
      ContentHash.toGatewayUrl(`bzz://${swarmHash}`),
      `https://api.gateway.ethswarm.org/bzz/${swarmHash}`
    )
    assert.strictEqual(ContentHash.toGatewayUrl("not a uri"), "not a uri")

    const gateways = { ipfs: "https://gateway.example/", swarm: "https://swarm.example" }

    assert.strictEqual(ContentHash.toGatewayUrl("ipns://app.eth", gateways), "https://gateway.example/ipns/app.eth")
    assert.strictEqual(ContentHash.toGatewayUrl(`ar://${arweaveTx}`, gateways), `https://arweave.net/${arweaveTx}`)
    assert.strictEqual(ContentHash.toGatewayUrl("constructor://x"), "constructor://x")
  })
})
