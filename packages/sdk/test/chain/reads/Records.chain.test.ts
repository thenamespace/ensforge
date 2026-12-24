import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Records } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { addresses, hugeText, texts } from "@ensforge/testing/internal/fixtures/values"
import { avatarImage } from "@ensforge/testing/internal/modules/mocks"
import { Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, keccak256, namehash, slice, stringToHex } from "viem"

import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Records reads on the Mainnet devnet", (it) => {
  it.effect(
    "reads a selection of every profile from an ENSv1 public resolver in one request",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")

        const records = yield* Records.get({
          name: fixture.name,
          texts: [...Object.keys(texts), "never-set"],
          // Arbitrum (42161) has no address of its own: it falls back to the default EVM address.
          addresses: ["eth", "btc", 0x8000_2105n, 0x8000_0089n, 0x8000_a4b1n],
          contentHash: true,
          abi: true,
          pubkey: true,
          interfaces: ["0x01ffc9a7", "0x12345678"]
        }).pipe(Effect.provide(layer))

        assert.strictEqual(records.resolver, factAddress(fixture.facts, "resolver"))
        assert.deepStrictEqual(records.texts, { ...texts, "never-set": null })
        assert.deepStrictEqual(records.addresses, {
          eth: Accounts.alice.address,
          btc: addresses.btcSegwitV0.text,
          "2147492101": Accounts.carol.address,
          // A zero address set on purpose blocks the default.
          "2147483785": null,
          "2147525809": Accounts.bob.address
        })
        // The CIDv0 `QmRAQB6…` of ENSIP-7, decoded to its CIDv1 form.
        assert.strictEqual(
          records.contentHash?.uri,
          "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
        )
        // The resolver answers the lowest content type the mask accepts.
        assert.deepStrictEqual(records.abi, { contentType: 1n, data: "0x5b5d", abi: [], uri: null })
        assert.isNull(records.pubkey)
        assert.deepStrictEqual(records.interfaces, { "0x01ffc9a7": Accounts.carol.address, "0x12345678": null })
      }),
    { meta: { cases: ["M:B1", "M:B8", "K02", "K03", "K05", "K15", "K16", "K25", "K29", "K30", "K41"] } }
  )

  it.effect("reports the name's resolver for an empty selection", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")

      const records = yield* Records.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.strictEqual(records.resolver, factAddress(fixture.facts, "resolver"))
    }))

  it.effect(
    "decodes zlib-compressed and URI ABI records",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")

        const [zlib, uri] = yield* Effect.all([
          Records.get({ name: fixture.name, abi: { contentTypes: 2n } }),
          Records.get({ name: fixture.name, abi: { contentTypes: 8n } })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(zlib.abi, { contentType: 2n, data: "0x789c8b8e0500011500b9", abi: [], uri: null })
        assert.strictEqual(uri.abi?.uri, "https://example.com/abi.json")
      }),
    { meta: { cases: ["K25"] } }
  )

  it.effect(
    "decodes the content hash of every protocol, and none for a codec it does not know",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = l1.fixtures.where({ records: "contenthash" })

        const hashes = yield* Effect.forEach(fixtures, (fixture) => Records.getContentHash({ name: fixture.name }))
          .pipe(
            Effect.provide(layer)
          )

        assert.deepStrictEqual(
          Object.fromEntries(
            fixtures.map((fixture, index) => [fixture.tags["codec"], hashes[index]?.protocol ?? null])
          ),
          { ipfs: "ipfs", ipns: "ipns", swarm: "bzz", onion3: "onion3", arweave: "ar", unknown: null }
        )
      }),
    { meta: { cases: ["K22", "K23"] } }
  )

  it.effect(
    "reads one address in the coin's own format",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.btc-taproot")

        const btc = yield* Records.getAddress({ name: fixture.name, coin: "btc" }).pipe(Effect.provide(layer))

        assert.strictEqual(btc, addresses.btcTaproot.text)
      }),
    { meta: { cases: ["K09"] } }
  )

  it.effect(
    "reads a text record over 20 KB",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.huge-text")

        const description = yield* Records.getText({ name: fixture.name, key: "description" }).pipe(
          Effect.provide(layer)
        )

        assert.strictEqual(description, hugeText)
      }),
    { meta: { cases: ["K19"] } }
  )

  it.effect(
    "reads records from an ENSv2 PermissionedResolver, where a zero address counts as set",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v2")

        const records = yield* Records.get({
          name: fixture.name,
          texts: ["url"],
          addresses: ["eth", 0x8000_2105n, 0x8000_0089n]
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(records.texts, { url: texts.url })
        assert.deepStrictEqual(records.addresses, {
          eth: Accounts.bob.address,
          "2147492101": Accounts.carol.address,
          "2147483785": null
        })
      }),
    { meta: { cases: ["M:B5", "K02", "K24"] } }
  )

  it.effect("reads a name without a resolver as no records, and fails with strict", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient
      const name = "never-registered-anywhere.eth"

      const [records, missing] = yield* Effect.all([
        Records.get({ name, texts: ["url"] }),
        Effect.flip(Records.getText({ name, key: "url", strict: true }))
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual(records, { resolver: null, texts: { url: null } })
      assert.deepStrictEqual([missing._tag, missing.reason._tag], ["ResolverError", "ResolverNotFound"])
    }))

  it.effect("fails with RecordNotFound for a record that is not set, with strict", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")

      const [missing, error] = yield* Effect.all([
        Records.getText({ name: fixture.name, key: "never-set" }),
        Effect.flip(Records.getText({ name: fixture.name, key: "never-set", strict: true }))
      ]).pipe(Effect.provide(layer))

      assert.isNull(missing)
      assert.deepStrictEqual([error._tag, error.reason._tag, error.operation], [
        "ResolverError",
        "RecordNotFound",
        "Records.getText"
      ])
    }))

  it.effect("fails with InvalidCoinType for a coin it does not know", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")

      const error = yield* Effect.flip(Records.getAddress({ name: fixture.name, coin: "not-a-coin" })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual([error._tag, error.reason._tag], ["InputError", "InvalidCoinType"])
    }))

  it.effect(
    "reads avatars as URLs, and NFT avatars as their image only while the name's address holds the token",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const kinds = ["https", "erc721-owned", "erc1155", "data-svg", "unknown-scheme", "erc721-not-owned"] as const
        const fixtures = yield* Effect.forEach(kinds, (kind) => l1.fixtures.byId(`records.avatar.${kind}`))

        const avatars = yield* Effect.forEach(fixtures, (fixture) => Records.getAvatar({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(avatars.slice(0, 3), ["https://ensforge.com/avatar.png", avatarImage, avatarImage])
        // A `data:` URL passes through as it is: consumers sanitize SVG.
        assert.isTrue(avatars[3]?.startsWith("data:image/svg+xml;base64,"))
        assert.deepStrictEqual(avatars.slice(4), [null, null])
      }),
    { meta: { cases: ["K33", "K34", "K35", "K36", "K38"] } }
  )

  it.effect(
    "reads a header as an avatar is read, an NFT header as its image",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.avatar.erc721-owned")
        const node = namehash(fixture.name)
        const resolver = factAddress(fixture.facts, "resolver")

        const header = yield* Effect.gen(function*() {
          const avatar = yield* l1.use((client) =>
            client.readContract({
              address: resolver,
              abi: Abis.shared.textResolver,
              functionName: "text",
              args: [node, "avatar"]
            })
          )
          yield* l1.send({
            account: Accounts.alice,
            to: resolver,
            data: encodeFunctionData({
              abi: Abis.v1.publicResolver,
              functionName: "setText",
              args: [node, "header", avatar]
            })
          })

          return yield* Records.getHeader({ name: fixture.name })
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.strictEqual(header, avatarImage)
      }),
    { meta: { cases: ["K42"] } }
  )

  it.effect(
    "reads NFT metadata a token URI holds as plain JSON, a `#` in it included",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.avatar.erc721-owned")
        const image = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' fill='#fff'/>"
        const token = l1.mocks.avatarToken

        const avatar = yield* Effect.gen(function*() {
          yield* l1.send({
            to: token.address,
            data: encodeFunctionData({
              abi: token.abi,
              functionName: "setMetadata",
              args: [`data:application/json;utf8,${JSON.stringify({ image })}`]
            })
          })

          return yield* Records.getAvatar({ name: fixture.name, strict: true })
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.strictEqual(avatar, image)
      }),
    { meta: { cases: ["K43"] } }
  )

  it.effect("reads no image from an NFT reference whose token ID no contract can take", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.avatar.erc721-owned")

      const avatar = yield* Effect.gen(function*() {
        yield* l1.send({
          account: Accounts.alice,
          to: factAddress(fixture.facts, "resolver"),
          data: encodeFunctionData({
            abi: Abis.v1.publicResolver,
            functionName: "setText",
            args: [
              namehash(fixture.name),
              "avatar",
              `eip155:${l1.chainId}/erc721:${l1.mocks.avatarToken.address}/${2n ** 256n}`
            ]
          })
        })

        return yield* Records.getAvatar({ name: fixture.name })
      }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

      assert.isNull(avatar)
    }))

  it.effect(
    "fails with a retryable GatewayRequestFailed, with strict, when NFT metadata does not load",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.avatar.erc721-owned")
        const token = l1.mocks.avatarToken

        const error = yield* Effect.gen(function*() {
          yield* l1.send({
            to: token.address,
            data: encodeFunctionData({
              abi: token.abi,
              functionName: "setMetadata",
              args: ["http://127.0.0.1:1/1.json"]
            })
          })

          return yield* Effect.flip(Records.getAvatar({ name: fixture.name, strict: true }))
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag, error.isRetryable], [
          "GatewayError",
          "GatewayRequestFailed",
          true
        ])
      }),
    { meta: { cases: ["K34"] } }
  )

  it.effect("fails with strict instead of answering null: RecordNotFound without an avatar, RecordInvalid without an image", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const ids = ["records.btc-taproot", "records.avatar.unknown-scheme", "records.avatar.erc721-not-owned"] as const
      const fixtures = yield* Effect.forEach(ids, (id) => l1.fixtures.byId(id))

      const errors = yield* Effect.forEach(
        fixtures,
        (fixture) => Effect.flip(Records.getAvatar({ name: fixture.name, strict: true }))
      ).pipe(Effect.provide(layer))

      assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag]), [
        ["ResolverError", "RecordNotFound"],
        ["ResolverError", "RecordInvalid"],
        ["ResolverError", "RecordInvalid"]
      ])
    }))
  it.effect(
    "reads the same records from a resolver that advertises ERC-7996 multicall and from one that does not",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const v1 = yield* l1.fixtures.byId("records.v1")
        const v2 = yield* l1.fixtures.byId("records.v2")
        const feature = slice(keccak256(stringToHex("eth.ens.resolver.extended.multicall")), 0, 4)
        const supports = (fixture: typeof v1) =>
          l1.use((client) =>
            client.readContract({
              address: factAddress(fixture.facts, "resolver"),
              abi: Abis.v2.permissionedResolver,
              functionName: "supportsFeature",
              args: [feature]
            })
          ).pipe(Effect.orElseSucceed(() => false))
        const read = (name: string) => Records.get({ name, texts: Object.keys(texts), contentHash: true })

        const [advertised, plain, multicall, separate] = yield* Effect.all([
          supports(v2),
          supports(v1),
          read(v2.name).pipe(Effect.provide(layer)),
          read(v1.name).pipe(Effect.provide(layer))
        ])

        assert.deepStrictEqual([advertised, plain], [true, false])
        assert.deepStrictEqual([multicall.texts, multicall.contentHash], [separate.texts, separate.contentHash])
        assert.strictEqual(multicall.texts["url"], texts.url)
      }),
    { meta: { cases: ["R30"] } }
  )
})
