import { assert, describe, it } from "@effect/vitest"
import { Indexer, IndexerBigname } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { type FakeIndexer, fixture, layerWith, makeFakeIndexer } from "./indexer.test-utils.ts"

const nick = "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"
const nickName = fixture("bigname", "name-nick") as { readonly data: Record<string, unknown> }

// Reads one name whose answer is nick.eth's with `fields` changed.
const nameWith = (server: FakeIndexer, path: string, fields: Record<string, unknown>) => {
  server.on(`/v1/names/${path}`, { body: { ...nickName, data: { ...nickName.data, ...fields } } })

  return Indexer.getName({ name: path }).pipe(Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))))
}

describe("Indexer answers", () => {
  it.effect("maps lists with their page and snapshot", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on(`/v1/addresses/${nick}/names`, { body: fixture("bigname", "names-nick") })
      server.on("/v1/names/nick.eth/subnames", { body: fixture("bigname", "subnames-nick") })

      const [names, subnames] = yield* Effect.all([
        Indexer.getNamesForAddress({ address: nick, relation: ["owner", "roleHolder"], includeTotal: true }),
        Indexer.getSubnames({ name: "nick.eth" })
      ]).pipe(Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))))

      assert.deepStrictEqual(names.items.map(({ name, relations }) => [name, relations]), [
        ["08h01.eth", ["owner", "manager", "roleHolder"]],
        ["abreakdown.eth", names.items[1]?.relations]
      ])
      assert.deepStrictEqual([names.hasMore, names.totalCount, names.asOf?.blockNumber], [true, 21, 26670520n])
      assert.isString(names.cursor)
      const request = server.requests.find(({ path }) => path.endsWith("/names") && path.startsWith("/v1/addresses"))
      assert.deepStrictEqual(
        [request?.query.get("relation"), request?.query.get("include")],
        ["owner,role_holder", "total_count"]
      )
      assert.strictEqual(subnames.items[0]?.name, "securitycouncil.nick.eth")
    }))

  it.effect(
    "keeps expiries past 2^53 exact",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()
        server.on("/v1/names/nick.eth/subnames", { body: fixture("bigname", "subnames-nick") })

        const [subnames, name] = yield* Effect.all([
          Indexer.getSubnames({ name: "nick.eth" }).pipe(
            Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
          ),
          nameWith(server, "saturated.eth", { ens_v1: { expires_at: "9223372036854775807" } })
        ])

        assert.strictEqual(subnames.items[0]?.expiresAt, 18446744073709551615n)
        assert.strictEqual(name?.ensV1?.expiresAt, 9223372036854775807n)
      }),
    { meta: { cases: ["T15"] } }
  )

  it.effect(
    "reads a missing expiry as its reason, never as 1970",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()

        const [notSet, never] = yield* Effect.all([
          nameWith(server, "notset.eth", { expires_at: null, expires_at_reason: "not_set" }),
          nameWith(server, "never.eth", { expires_at: null, expires_at_reason: "no_expiry" })
        ])

        assert.deepStrictEqual([notSet?.expiresAt, notSet?.expiryReason], [null, "notSet"])
        assert.deepStrictEqual([never?.expiresAt, never?.expiryReason], [null, "noExpiry"])
      }),
    { meta: { cases: ["T13"] } }
  )

  it.effect(
    "reads a lapsed wrapped name with its wrapper expiry and no owner",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()

        const name = yield* nameWith(server, "lapsed.eth", {
          owner: null,
          manager: null,
          ens_v1: { wrapper_state: "lapsed", wrapper_expires_at: "1700000000", wrapper_fuses: null }
        })

        assert.deepStrictEqual(
          [name?.owner, name?.manager, name?.ensV1?.wrapperState, name?.ensV1?.wrapperExpiresAt],
          [null, null, "lapsed", 1700000000n]
        )
      }),
    { meta: { cases: ["W10"] } }
  )

  it.effect(
    "reads a name without a live ENSv2 entry with its owner, its expiry and why it does not resolve",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()

        const name = yield* nameWith(server, "cutover.eth", {
          resolver: null,
          unresolvable_reason: "no_live_ens_v2_entry"
        })

        assert.deepStrictEqual(
          [name?.owner, name?.expiresAt, name?.resolver, name?.unresolvableReason],
          [nick, 2051983306n, null, "no_live_ens_v2_entry"]
        )
      }),
    { meta: { cases: ["O32"] } }
  )

  it.effect(
    "reads the canonical name of an alias",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()

        const name = yield* nameWith(server, "alias.eth", { canonical_name: "nick.eth" })

        assert.strictEqual(name?.canonicalName, "nick.eth")
      }),
    { meta: { cases: ["I09"] } }
  )

  it.effect(
    "reads each status, and a status bigname adds later as unknown",
    () =>
      Effect.gen(function*() {
        const server = yield* makeFakeIndexer()

        const names = yield* Effect.all(
          ["active", "expired", "released", "unregistered", "frozen"].map((status) =>
            nameWith(server, `${status}.eth`, { status })
          )
        )

        assert.deepStrictEqual(names.map((name) => name?.status), [
          "active",
          "expired",
          "released",
          "unregistered",
          null
        ])
      }),
    { meta: { cases: ["I01"] } }
  )

  it.effect("maps history, events, search, expiry, permissions and resolvers", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/names/nick.eth/history", { body: fixture("bigname", "history-nick") })
      server.on("/v1/events", { body: fixture("bigname", "events") })
      server.on("/v1/search", { body: fixture("bigname", "search-nick") })
      server.on("/v1/names", { body: fixture("bigname", "expiry") })
      server.on("/v1/permissions", { body: fixture("bigname", "permissions-nick") })
      server.on("/v1/resolvers", { body: fixture("bigname", "resolvers-rh") })

      const [history, events, search, expiry, permissions, resolvers] = yield* Effect.all([
        Indexer.getHistory({ name: "nick.eth", types: ["record"], includeChildRegistrations: true }),
        Indexer.getEvents({ name: "nick.eth", fromBlock: 1n }),
        Indexer.search({ query: "nick" }),
        Indexer.getNamesByExpiry({
          windows: [{ after: 1800000000n, before: new Date(1800086400000) }, { after: 1n, before: 2n }]
        }),
        Indexer.getPermissions({ name: "nick.eth", includeLineage: true }),
        Indexer.getResolvers({ roleHolder: nick })
      ]).pipe(Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))))

      assert.deepStrictEqual(
        [history.items[0]?.type, history.items[0]?.action, history.items[0]?.contract],
        ["record", "record_changed", "0xF4f1007EA430848F2fAd60e405A54Fc100fEc341"]
      )
      assert.strictEqual(events.items[0]?.name, "nick.eth")
      assert.strictEqual(search.items[1]?.status, "released")
      assert.strictEqual(expiry.items[0]?.owner, "0x22085DdF122BbE0C74bf8822a8B0034B34e7B00c")
      assert.deepStrictEqual(permissions.items[0]?.powers, ["register_reserved"])
      assert.deepStrictEqual([permissions.completeness, resolvers.items[0]?.grantCount], ["partial", 1])

      const query = (path: string) => server.requests.find((request) => request.path === path)?.query
      assert.strictEqual(query("/v1/names/nick.eth/history")?.get("include"), "data,child_registrations")
      assert.deepStrictEqual(query("/v1/names")?.getAll("expires_window"), ["1800000000..1800086400", "1..2"])
      assert.strictEqual(query("/v1/permissions")?.get("include"), "lineage")
    }))

  it.effect("says when a looked-up address has more names than the page it lists", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      const address = nick.toLowerCase()
      const answer = (hasMore: boolean) => ({
        input: { address },
        kind: "address",
        status: "ok",
        records: [],
        page: { cursor: null, next_cursor: hasMore ? "next" : null, page_size: 50, total_count: 51, has_more: hasMore }
      })
      server.on("/v1/lookup", { body: { data: [answer(true), answer(false)] } })

      const { results } = yield* Indexer.lookup({ inputs: [address, address] }).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
      )

      assert.deepStrictEqual(results.map((result) => result.hasMore), [true, false])
    }))

  it.effect("maps a lookup, a primary name, a namespace and the status", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      server.on("/v1/lookup", { body: fixture("bigname", "lookup") })
      server.on(`/v1/addresses/${nick}/primary-name`, { body: fixture("bigname", "primary-nick") })

      const [lookup, primary, namespace, status] = yield* Effect.all([
        Indexer.lookup({ inputs: ["nick.eth", nick.toLowerCase()] }),
        Indexer.getPrimaryName({ address: nick }),
        Indexer.getNamespace({ namespace: "basenames", strict: true }),
        Indexer.getStatus()
      ]).pipe(Effect.provide(layerWith(IndexerBigname.make({ url: server.url }))))

      assert.deepStrictEqual([lookup.results[0]?.status, lookup.results[0]?.name?.name], ["ok", "nick.eth"])
      assert.deepStrictEqual(server.requests.find(({ path }) => path === "/v1/lookup")?.body, {
        inputs: [{ name: "nick.eth" }, { address: nick.toLowerCase() }]
      })
      assert.deepStrictEqual([primary.name, primary.source, primary.coinType], ["nick.eth", "verified", 60n])
      assert.deepStrictEqual(namespace.networks.map((network) => network.chainId), [8453, 1])
      assert.deepStrictEqual([status.status, status.chains[1]?.indexed], ["ready", 26670520n])
    }))
})
