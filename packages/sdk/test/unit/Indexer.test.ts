import { assert, describe, it } from "@effect/vitest"
import { Indexer as PromiseIndexer } from "@ensforge/sdk"
import { Indexer, IndexerBigname } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { labelhash } from "viem"
import { sepolia } from "viem/chains"

import { clientWith, fixture, layerWith, makeFakeIndexer, type Read } from "./indexer.test-utils.ts"

const nick = "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"

// An indexer that records the queries it receives and answers each with an empty page or `null`.
const recording = () => {
  const queries: Array<unknown> = []
  const page = (query: unknown) => {
    queries.push(query)

    return Effect.succeed({ items: [], cursor: null, hasMore: false, totalCount: null })
  }
  const one = (query: unknown) => {
    queries.push(query)

    return Effect.succeed(null)
  }
  const indexer = PromiseIndexer.make({
    id: "recording",
    getName: one,
    getRecords: one,
    getSubnames: page,
    getNamesForAddress: page,
    getPermissions: page,
    search: page
  })

  return { queries, indexer }
}

describe("Indexer reads", () => {
  it.effect("reads a name from bigname, checksummed and with exact bigints", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/names/nick.eth", { body: fixture("bigname", "name-nick") })

      const name = yield* Indexer.getName({ name: "Nick.ETH" }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
      )

      assert.strictEqual(name?.name, "nick.eth")
      assert.strictEqual(name?.owner, nick)
      assert.strictEqual(name?.expiresAt, 2051983306n)
      assert.strictEqual(name?.authority, "ensV2")
      assert.strictEqual(name?.indexer, "bigname")
      assert.strictEqual(name?.records?.texts["com.github"], "arachnid")
      const request = server.requests.find(({ path }) => path === "/v1/names/nick.eth")
      assert.strictEqual(request?.query.get("namespace"), "ens")
    }))

  it.effect("answers null for a name the indexer does not know, and fails with IndexerNotFound with strict", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      const layer = layerWith(IndexerBigname.make({ url: server.url }))

      const missing = yield* Indexer.getName({ name: "unknown.eth" }).pipe(Effect.provide(layer))
      const strict = yield* Indexer.getName({ name: "unknown.eth", strict: true }).pipe(
        Effect.provide(layer),
        Effect.flip
      )

      assert.isNull(missing)
      assert.deepStrictEqual(
        [strict._tag, strict.code, strict.operation, strict.ensName],
        ["IndexerError", "INDEXER_NOT_FOUND", "Indexer.getName", "unknown.eth"]
      )
    }))

  it.effect("fails without an indexer with ConfigError (IndexerNotConfigured)", () =>
    Effect.gen(function*() {
      const error = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(undefined)), Effect.flip)

      assert.deepStrictEqual([error._tag, error.code], ["ConfigError", "INDEXER_NOT_CONFIGURED"])
    }))

  it.effect("fails with IndexerUnsupported for a method the indexer does not serve", () =>
    Effect.gen(function*() {
      const error = yield* Indexer.getStatus().pipe(Effect.provide(layerWith(recording().indexer)), Effect.flip)

      assert.deepStrictEqual([error.code, error.operation], ["INDEXER_UNSUPPORTED", "Indexer.getStatus"])
    }))

  it.effect(
    "reads `*.base.eth` as Basenames and `base.eth` as ENS, encoded labels included, and base.eth's subnames on Base",
    () =>
      Effect.gen(function*() {
        const { queries, indexer } = recording()
        const names = [
          "base.eth",
          "x.base.eth",
          `x.[${labelhash("base").slice(2)}].eth`,
          `x.base.[${labelhash("eth").slice(2)}]`
        ]

        yield* Effect.forEach(names, (name) => Indexer.getName({ name })).pipe(Effect.provide(layerWith(indexer)))
        yield* Indexer.getSubnames({ name: "base.eth" }).pipe(Effect.provide(layerWith(indexer)))

        assert.deepStrictEqual(
          queries.map((query) => (query as { namespace: string }).namespace),
          ["ens", "basenames", "basenames", "basenames", "basenames"]
        )
      }),
    { meta: { cases: ["H12", "H20"] } }
  )

  it.effect("reads `*.basetest.eth` as Basenames on Sepolia", () =>
    Effect.gen(function*() {
      const { queries, indexer } = recording()

      yield* Indexer.getName({ name: "x.basetest.eth" }).pipe(Effect.provide(layerWith(indexer, sepolia)))

      assert.strictEqual((queries[0] as { namespace: string }).namespace, "basenames")
    }))

  it.effect("fails with IndexerUnsupported for Linea and Celo names, and for their parents' subnames", () =>
    Effect.gen(function*() {
      const { queries, indexer } = recording()
      const layer = layerWith(indexer)

      const errors = yield* Effect.forEach(
        <ReadonlyArray<Read>> [
          Indexer.getName({ name: "x.linea.eth" }),
          Indexer.getName({ name: "x.celo.eth" }),
          Indexer.getSubnames({ name: "linea.eth" })
        ],
        (read) => Effect.flip(read)
      ).pipe(Effect.provide(layer))
      yield* Indexer.getName({ name: "linea.eth" }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(errors.map((error) => error.code), [
        "INDEXER_UNSUPPORTED",
        "INDEXER_UNSUPPORTED",
        "INDEXER_UNSUPPORTED"
      ])
      assert.deepStrictEqual(queries, [{ name: "linea.eth", namespace: "ens" }])
    }))

  it.effect("checks input before asking the indexer", () =>
    Effect.gen(function*() {
      const { queries, indexer } = recording()

      const errors = yield* Effect.forEach(
        <ReadonlyArray<Read>> [
          Indexer.getName({ name: "" }),
          Indexer.getName({ name: "a..eth" }),
          Indexer.getNamesForAddress({ address: "0x12" }),
          Indexer.getNamesForAddress({ address: nick, coin: "not-a-coin" }),
          Indexer.search({ query: "  " }),
          Indexer.lookup({ inputs: [] }),
          Indexer.lookup({ inputs: Array.from({ length: 1001 }, () => "nick.eth") }),
          Indexer.getPermissions({ name: "nick.eth", address: nick } as never)
        ],
        (read) => Effect.flip(read)
      ).pipe(Effect.provide(layerWith(indexer)))

      assert.deepStrictEqual(errors.map((error) => error.reason._tag), [
        "InvalidName",
        "InvalidName",
        "InvalidAddress",
        "InvalidCoinType",
        "InvalidArgument",
        "InvalidArgument",
        "InvalidArgument",
        "InvalidArgument"
      ])
      assert.deepStrictEqual(queries, [])
    }))

  it.effect("passes adapters checked queries: checksummed addresses, coin types and a trimmed search", () =>
    Effect.gen(function*() {
      const { queries, indexer } = recording()
      const layer = layerWith(indexer)

      yield* Indexer.getNamesForAddress({ address: nick.toLowerCase(), coin: { chainId: 10 }, parent: "ETH" }).pipe(
        Effect.provide(layer)
      )
      yield* Indexer.search({ query: " Nick " }).pipe(Effect.provide(layer))
      yield* Indexer.getPermissions({ address: nick.toLowerCase() }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(queries, [
        { address: nick, coinType: 0x8000000an, parent: "eth" },
        { query: "nick" },
        { address: nick }
      ])
    }))

  it.effect("sends record keys as the indexer spells them, with the inventory", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/names/nick.eth/records", { body: fixture("bigname", "records-nick") })

      const records = yield* Indexer.getRecords({ name: "nick.eth", keys: ["avatar", "addr:60", "contenthash"] }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
      )

      const request = server.requests.find(({ path }) => path === "/v1/names/nick.eth/records")
      assert.strictEqual(request?.query.get("keys"), "text:avatar,addr:60,contenthash")
      assert.strictEqual(request?.query.get("include"), "inventory")
      assert.strictEqual(records?.texts["avatar"], "https://euc.li/nick.eth")
    }))

  it("reads through the Promise API, with the same errors", async () => {
    const ens = clientWith(undefined)

    const error = await PromiseIndexer.getStatus(ens).then(() => undefined, (failure) => failure)

    assert.deepStrictEqual([error?._tag, error?.code], ["ConfigError", "INDEXER_NOT_CONFIGURED"])
  })
})
