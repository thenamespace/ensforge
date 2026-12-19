import { assert, describe, it } from "@effect/vitest"
import { ContentHash } from "@ensforge/sdk"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { stringToHex } from "viem"

// ENSIP-7's IPFS example; the CIDv1 form is the same multihash.
const ipfsV0 = "QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4"
const ipfsV1 = "bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
const ipfsBytes = "0xe3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f"
const swarmHash = "d1de9994b4d039f6548d191eb26786769f580809256b4685ef316805265ea162"
const arweaveTx = "ys32Pt8uC7TrVxHdOLByOspfPEq2LO63wREHQIM9SJQ"
const onion3 = "p53lf57qovyuvwsc6xnrppyply3vtqm7l6pcobkmyqsiofyeznfu5uqd"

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
      [`ar://${arweaveTx}`, `0x90b2ca05${Buffer.from(arweaveTx, "base64url").toString("hex")}`]
    ] as const
    for (const [uri, expected] of cases) assert.strictEqual(ContentHash.encodeUnsafe(uri), expected, uri)
  })

  it("rejects URIs it cannot encode", () => {
    for (
      const uri of ["", "ipfs", "ipfs://", `IPFS://${ipfsV0}`, `swarm://${swarmHash}`, "https://x.com", "ipfs://nope"]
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
      ]
    ] as const
    for (const [data, protocol, value] of cases) {
      assert.deepStrictEqual(ContentHash.decodeUnsafe(data), { protocol, value, uri: `${protocol}://${value}` })
    }
    assert.isNull(ContentHash.decodeUnsafe("0x"))
  })

  it("rejects bytes that are no content hash", () => {
    for (const data of ["0xff", "0x00", `0x90b2da05${Str.repeat(32)("00")}`] as const) {
      assert.strictEqual(tagOf(ContentHash.decode(data)), "InvalidContentHash", data)
    }
  })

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
