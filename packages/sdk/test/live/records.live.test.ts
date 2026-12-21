import { assert, layer } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { CoinType, ContentHash, Ensforge, InteropAddress, Records, Resolver, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { decodeFunctionResult, encodeFunctionData, namehash, parseAbi } from "viem"
import { base } from "viem/chains"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register } from "./live.test-utils.ts"

const signer = accountOf("records")
const name = `${label("records", "profile")}.eth`

const btc = "bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0"
// The wrapped SOL mint: a valid 32-byte base58 Solana address.
const sol = "So11111111111111111111111111111111111111112"
const ipfs = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
const ipns = "ipns://k51qzi5uqu5dgutdk6i1ynyzgkqngpha5xpgia3a5qqp4jsh0u4csozksxel3r"
const avatar = "https://ensforge.example/avatar.png"
const abi = parseAbi(["function ping() returns (bool)"])
const interop = "com.ensforge.interop"

const Profile = Records.schema({
  texts: { "com.ensforge.level": Schema.FiniteFromString },
  addresses: { eth: true }
})

layer(liveClient("records"), { excludeTestServices: true })("Records on Sepolia", (it) => {
  it.effect("writes addresses, texts, a content hash, an ABI and an interface in one write, and reads them back", () =>
    Effect.gen(function*() {
      const baseCoin = Result.getOrThrow(CoinType.fromChainId(base.id))
      yield* register("records", { names: name })

      yield* Write.send(Records.set({
        name,
        addresses: { eth: signer.address, [baseCoin.toString()]: signer.address, btc, sol },
        texts: { avatar, url: "https://ensforge.dev", description: "live", "com.github": "ensforge" },
        contentHash: ipfs,
        abi: { value: abi },
        interfaces: { "0x01ffc9a7": signer.address }
      }))
      const records = yield* Records.get({
        name,
        addresses: ["eth", baseCoin, "btc", "sol"],
        texts: ["avatar", "url", "description", "com.github"],
        contentHash: true,
        abi: true,
        interfaces: ["0x01ffc9a7"]
      })

      assert.deepStrictEqual(records.addresses, {
        eth: signer.address,
        [baseCoin.toString()]: signer.address,
        btc,
        sol
      })
      assert.deepStrictEqual(records.texts, {
        avatar,
        url: "https://ensforge.dev",
        description: "live",
        "com.github": "ensforge"
      })
      assert.strictEqual(records.contentHash?.uri, ipfs)
      assert.deepInclude(records.abi, { contentType: 1n, abi })
      assert.deepStrictEqual(records.interfaces, { "0x01ffc9a7": signer.address })
    }))

  it.effect("reports the name's resolver for an empty selection", () =>
    Effect.gen(function*() {
      const info = yield* Resolver.get({ name, strict: true })

      const records = yield* Records.get({ name })

      assert.strictEqual(records.resolver, info.address)
    }))

  it.effect("reads single records with the getters, by symbol and by chain", () =>
    Effect.gen(function*() {
      const [eth, onBase, bitcoin, url, contentHash, keys] = yield* Effect.all([
        Records.getAddress({ name }),
        Records.getAddress({ name, coin: { chainId: base.id } }),
        Records.getAddress({ name, coin: "btc" }),
        Records.getText({ name, key: "url" }),
        Records.getContentHash({ name }),
        Records.getText({ name, key: "header" })
      ])

      assert.deepStrictEqual([eth, onBase, bitcoin, url, contentHash?.uri, keys], [
        signer.address,
        signer.address,
        btc,
        "https://ensforge.dev",
        ipfs,
        null
      ])
      assert.include(Records.textKeys, "com.github")
    }))

  it.effect("reads an HTTPS avatar as is, and an IPFS avatar and header through the client's gateway", () =>
    Effect.gen(function*() {
      const ens = yield* Ensforge.Ensforge

      const https = yield* Records.getAvatar({ name })
      yield* Write.send(Records.set({ name, texts: { avatar: ipfs, header: ipfs } }))
      const fromIpfs = yield* Records.getAvatar({ name })
      const header = yield* Records.getHeader({ name })

      assert.strictEqual(https, avatar)
      assert.strictEqual(fromIpfs, ContentHash.toGatewayUrl(ipfs, ens.config.gateways))
      assert.strictEqual(header, fromIpfs)
    }))

  it.effect("replaces the IPFS content hash with an IPNS one, stored as ContentHash encodes it", () =>
    Effect.gen(function*() {
      const contenthash = { abi: Abis.shared.contenthashResolver, functionName: "contenthash" } as const

      yield* Write.send(Records.set({ name, contentHash: ipns }))
      const read = yield* Records.getContentHash({ name, strict: true })
      const stored = yield* Resolver.resolve({
        name,
        data: encodeFunctionData({ ...contenthash, args: [namehash(name)] })
      })

      assert.strictEqual(read.uri, ipns)
      assert.strictEqual(
        decodeFunctionResult({ ...contenthash, data: stored.data }),
        Result.getOrThrow(ContentHash.encode(ipns))
      )
    }))

  it.effect("round-trips an ERC-7930 interop address through a data record", () =>
    Effect.gen(function*() {
      const encoded = Result.getOrThrow(InteropAddress.encode({ chainId: base.id, address: signer.address }))

      yield* Write.send(Records.set({ name, data: { [interop]: encoded } }))
      const records = yield* Records.get({ name, data: [interop] })

      assert.strictEqual(records.data[interop], encoded)
      assert.deepInclude(Result.getOrThrow(InteropAddress.decode(records.data[interop]!)), {
        _tag: "Evm",
        chainId: base.id,
        address: signer.address
      })
    }))

  it.effect("writes typed records with a schema and reads them back typed", () =>
    Effect.gen(function*() {
      yield* Write.send(Records.setTyped({ name, schema: Profile, records: { texts: { "com.ensforge.level": 3 } } }))
      const typed = yield* Records.getTyped({ name, schema: Profile })
      const raw = yield* Records.get({ name, ...Profile.selection })

      assert.strictEqual(typed.texts["com.ensforge.level"], 3)
      assert.strictEqual(typed.addresses.eth, signer.address)
      assert.deepInclude(Result.getOrThrow(Records.decodeTyped(Profile, raw)), typed)
      assert.deepStrictEqual(
        Result.getOrThrow(Records.encodeTyped(Profile, { texts: { "com.ensforge.level": 3 } })),
        { texts: { "com.ensforge.level": "3" } }
      )
    }))

  it.effect("refuses invalid values before reading the chain, and a public key on a PermissionedResolver", () =>
    Effect.gen(function*() {
      const invalid = yield* Effect.all([
        Effect.flip(Records.validate({ addresses: { eth: "0x1234" } })),
        Effect.flip(Records.validate({ addresses: { btc: signer.address } })),
        Effect.flip(Records.validate({ contentHash: "ipfs://not-a-cid" })),
        Effect.flip(Records.validate({ addresses: { "not-a-coin": signer.address } }))
      ])
      const pubkey = yield* Effect.flip(
        Write.prepare(Records.set({ name, pubkey: { x: `0x${"11".repeat(32)}`, y: `0x${"22".repeat(32)}` } }))
      )

      assert.deepStrictEqual(invalid.map((error) => error.reason._tag), [
        "InvalidAddress",
        "InvalidAddress",
        "InvalidContentHash",
        "InvalidCoinType"
      ])
      assert.strictEqual(pubkey._tag, "ResolverError")
      assert.strictEqual(pubkey.reason._tag, "ResolverProfileUnsupported")
    }))
})
