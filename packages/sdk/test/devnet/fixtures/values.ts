import type { Hex } from "viem"

/**
 * Coin types (ENSIP-9, ENSIP-11).
 *
 * @internal
 */
export const coins = {
  btc: 0n,
  eth: 60n,
  /** ENSIP-19's default EVM address. */
  defaultEvm: 0x8000_0000n,
  base: 0x8000_2105n,
  polygon: 0x8000_0089n
} as const

/**
 * Bitcoin address bytes with their text form, from the BIP-173 and BIP-350 test vectors.
 *
 * @internal
 */
export const addresses = {
  btcSegwitV0: {
    text: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    bytes: "0x0014751e76e8199196d454941c45d1b3a323f1433bd6"
  },
  btcTaproot: {
    text: "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0",
    bytes: "0x512079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"
  }
} as const

/**
 * ENSIP-7 content hashes of every codec ensforge decodes, plus one it does not know. Each is the encoding of the
 * value in its comment.
 *
 * @internal
 */
export const contenthashes = {
  /** `ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4`, ENSIP-7's example. */
  ipfs: "0xe3010170122029f2d17be6139079dc48696d1f582a8530eb9805b561eda517e22a892c7e3f1f",
  /** `ipns://k51qzi5uqu5dgutdk6i1ynyzgkqngpha5xpgia3a5qqp4jsh0u4csozksxel3r` */
  ipns: "0xe50101720024080112201b002d73dc3db78649e1e3717f3dd66edd066afe2c1f861d4b1a638a155a1357",
  /** `bzz://d1de9994b4d039f6548d191eb26786769f580809256b4685ef316805265ea162` */
  swarm: "0xe40101fa011b20d1de9994b4d039f6548d191eb26786769f580809256b4685ef316805265ea162",
  /** `onion3://p53lf57qovyuvwsc6xnrppyply3vtqm7l6pcobkmyqsiofyeznfu5uqd` */
  onion3:
    "0xbd037035336c663537716f7679757677736336786e72707079706c79337674716d376c3670636f626b6d797173696f6679657a6e667535757164",
  /** `ar://ys32Pt8uC7TrVxHdOLByOspfPEq2LO63wREHQIM9SJQ` */
  arweave: "0x90b2ca05cacdf63edf2e0bb4eb5711dd38b0723aca5f3c4ab62ceeb7c1110740833d4894",
  unknown: "0xdeadbeef"
} as const satisfies { readonly [codec: string]: Hex }

/**
 * ABI records of three content types: JSON (1), zlib-compressed JSON (2) and URI (8).
 *
 * @internal
 */
export const abis = [
  [1n, "0x5b5d"],
  [2n, "0x789c8b8e0500011500b9"],
  [8n, "0x68747470733a2f2f6578616d706c652e636f6d2f6162692e6a736f6e"]
] as const satisfies ReadonlyArray<readonly [bigint, Hex]>

/**
 * Texts that exercise encoding: unicode, an ENSIP-25 key, and a `display` that does not match the name.
 *
 * @internal
 */
export const texts = {
  url: "https://ensforge.com",
  description: "Records written by the ensforge devnet fixtures",
  "com.twitter": "ensforge",
  unicode: "こんにちは 👋 — Ünïcødé",
  display: "SOMEONE-ELSE.eth",
  "agent-registration[0x0000000000000000000000000000000000000001][1]": "agent"
} as const

/**
 * A text over 20 KB: readable, but expensive to read in one `eth_call`.
 *
 * @internal
 */
export const hugeText = "ens".repeat(8_000)
