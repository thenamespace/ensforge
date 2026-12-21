import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { ContentHash, Records, Resolver } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { contenthashes, texts } from "@ensforge/testing/internal/fixtures/values"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { encodeAbiParameters, encodeFunctionData, namehash, stringToHex } from "viem"

import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Record profiles on the Mainnet devnet", (it) => {
  it.effect(
    "reads the ETH address the legacy addr(node) shares with addr(node, 60)",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")

        const [address, legacy] = yield* Effect.all([
          Records.getAddress({ name: fixture.name, coin: 60n, strict: true }),
          Resolver.resolve({
            name: fixture.name,
            data: encodeFunctionData({
              abi: Abis.shared.addrResolver,
              functionName: "addr",
              args: [namehash(fixture.name)]
            })
          })
        ]).pipe(Effect.provide(layer))

        assert.strictEqual(address, Accounts.alice.address)
        assert.strictEqual(legacy.data, encodeAbiParameters([{ type: "address" }], [Accounts.alice.address]))
      }),
    { meta: { cases: ["K01"] } }
  )

  it.effect(
    "never falls back to the default EVM address for a coin set to the zero address, on either resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.all([l1.fixtures.byId("records.v1"), l1.fixtures.byId("records.v2")])

        const [polygon, arbitrum] = yield* Effect.all([
          Effect.forEach(fixtures, (fixture) => Records.getAddress({ name: fixture.name, coin: 0x8000_0089n })),
          Effect.forEach(fixtures, (fixture) => Records.getAddress({ name: fixture.name, coin: 0x8000_a4b1n }))
        ]).pipe(Effect.provide(layer))

        // The zero address is set: it blocks the default each resolver holds for chains without an address of their
        // own, such as Arbitrum.
        assert.deepStrictEqual(polygon, [null, null])
        assert.deepStrictEqual(arbitrum, [Accounts.bob.address, Accounts.carol.address])
      }),
    { meta: { cases: ["K04"] } }
  )

  it.effect(
    "reads an ENSIP-7 CIDv0 content hash as its CIDv1 form, which encodes back to the bytes on chain",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.contenthash.ipfs")

        const decoded = yield* Records.getContentHash({ name: fixture.name, strict: true }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(decoded, {
          protocol: "ipfs",
          value: "bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4",
          uri: "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
        })
        assert.deepStrictEqual(
          [
            ContentHash.encode(decoded.uri),
            ContentHash.encode("ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4")
          ],
          [Result.succeed(contenthashes.ipfs), Result.succeed(contenthashes.ipfs)]
        )
      }),
    { meta: { cases: ["K21"] } }
  )

  it.effect(
    "reads an ABI record of content type 2^255 from a PermissionedResolver, and none from an ENSv1 resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [v1, v2] = yield* Effect.all([l1.fixtures.byId("records.v1"), l1.fixtures.byId("records.v2")])
        const contentTypes = 1n << 255n

        const [onV1, onV2] = yield* Effect.all([
          Records.get({ name: v1.name, abi: { contentTypes } }),
          Records.get({ name: v2.name, abi: { contentTypes } })
        ]).pipe(Effect.provide(layer))

        assert.isNull(onV1.abi)
        assert.deepStrictEqual(onV2.abi, { contentType: contentTypes, data: "0x5b5d", abi: null, uri: null })
      }),
    { meta: { cases: ["K26"] } }
  )

  it.effect(
    "reads ENSIP-24 data records, a missing key and an ENSv1 resolver without the profile as null",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [v1, v2] = yield* Effect.all([l1.fixtures.byId("records.v1"), l1.fixtures.byId("records.v2")])

        const [onV2, onV1, error] = yield* Effect.all([
          Records.get({ name: v2.name, data: ["eth.ens.example", "never-set"] }),
          Records.get({ name: v1.name, data: ["eth.ens.example"], texts: ["url"] }),
          Effect.flip(Records.get({ name: v1.name, data: ["eth.ens.example"], strict: true }))
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(onV2, {
          resolver: factAddress(v2.facts, "resolver"),
          data: { "eth.ens.example": stringToHex("data record"), "never-set": null }
        })
        // The ENSv1 resolver reverts the call it lacks; the other records of the read are kept.
        assert.deepStrictEqual([onV1.data, onV1.texts], [{ "eth.ens.example": null }, { url: texts.url }])
        assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "ResolverProfileUnsupported"])
      }),
    { meta: { cases: ["K31", "R10"] } }
  )

  it.effect(
    "reads the default record of a PermissionedResolver for a name without records of its own",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v2.default")

        const records = yield* Records.get({ name: fixture.name, texts: ["url", "description"] }).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(records, {
          resolver: factAddress(fixture.facts, "resolver"),
          texts: { url: String(fixture.facts["defaultUrl"]), description: null }
        })
      }),
    { meta: { cases: ["R21"] } }
  )

  it.effect(
    "reads a linked name's records from the record set it shares with its target",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const linked = yield* l1.fixtures.byId("records.v2.linked")
        const selection = { texts: Object.keys(texts), addresses: ["eth", 0x8000_2105n], contentHash: true } as const

        const [link, target] = yield* Effect.all([
          Records.get({ name: linked.name, ...selection }),
          Records.get({ name: String(linked.facts["target"]), ...selection })
        ]).pipe(Effect.provide(layer))

        // `records-linked.eth` has no records of its own: every value comes through its link.
        assert.deepStrictEqual(link, target)
        assert.deepStrictEqual([link.texts, link.addresses], [texts, {
          eth: Accounts.bob.address,
          "2147492101": Accounts.carol.address
        }])
      }),
    { meta: { cases: ["R22", "R23"] } }
  )

  it.effect(
    "keeps an ABI record that does not decode as its raw bytes, and the other records of the read",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.abi-malformed")

        const [zlib, cbor] = yield* Effect.all([
          Records.get({ name: fixture.name, texts: ["url"], abi: { contentTypes: 2n } }),
          Records.get({ name: fixture.name, texts: ["url"], abi: { contentTypes: 4n } })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual([zlib.abi, zlib.texts], [
          { contentType: 2n, data: "0x00ff", abi: null, uri: null },
          { url: "https://ensforge.com" }
        ])
        assert.deepStrictEqual(cbor.abi, { contentType: 4n, data: "0xa1", abi: null, uri: null })
      }),
    { meta: { cases: ["K27"] } }
  )
})
