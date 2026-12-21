import { assert, describe, it } from "@effect/vitest"
import { Indexer, IndexerBigname } from "@ensforge/sdk/effect"
import * as Wire from "@ensforge/sdk/internal/indexer/wire/common"
import * as WireNames from "@ensforge/sdk/internal/indexer/wire/names"
import * as WireOther from "@ensforge/sdk/internal/indexer/wire/other"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { readFileSync } from "node:fs"

import { fixture, layerWith, makeFakeIndexer, type Read } from "./indexer.test-utils.ts"

// The recorded answers each decode with the wire Schema of their route, so the Schemas fit what the indexers serve.
const routes = [
  ["bigname", "name-nick", WireNames.NameRecord],
  ["bigname", "names-nick", Schema.Array(WireNames.AddressName)],
  ["bigname", "subnames-nick", Schema.Array(WireNames.Subname)],
  ["bigname", "search-nick", Schema.Array(WireNames.SearchName)],
  ["bigname", "expiry", Schema.Array(WireNames.SearchName)],
  ["bigname", "history-nick", Schema.Array(WireOther.HistoryEvent)],
  ["bigname", "events", Schema.Array(WireOther.HistoryEvent)],
  ["bigname", "records-nick", WireOther.NameRecords],
  ["bigname", "primary-nick", WireOther.PrimaryName],
  ["bigname", "lookup", Schema.Array(WireOther.LookupResult)],
  ["bigname", "permissions-nick", Schema.Array(WireOther.PermissionRow)],
  ["bigname", "resolvers-rh", Schema.Array(WireOther.RoleHolderResolver)],
  ["bigname", "namespace-ens", WireOther.Namespace],
  ["bigname", "namespace-basenames", WireOther.Namespace],
  ["bigname", "status", WireOther.StatusData],
  ["goldsky", "name-jesse", WireNames.NameRecord],
  ["goldsky", "namespace-ens", WireOther.Namespace],
  ["goldsky", "namespace-basenames", WireOther.Namespace],
  ["goldsky", "status", WireOther.StatusData]
] as const

const nick = "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5"
const resolver = { address: "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63", chainId: 1 }
const time = { from: 1_700_000_000n, to: 1_800_000_000n }
const history = {
  types: ["record"],
  excludeTypes: ["transfer"],
  kinds: ["RecordChanged"],
  recordKey: "avatar",
  ...time
} as const

// Every read with every option it sends: bigname answers 400 to a parameter or value its route does not declare.
const reads: ReadonlyArray<Read> = [
  Indexer.getName({ name: "nick.eth", source: "verified", at: { timestamp: 1_700_000_000n }, finality: "safe" }),
  Indexer.getNamesForAddress({
    address: nick,
    relation: ["owner", "manager", "roleHolder"],
    parent: "eth",
    authority: ["ensV1", "ensV2"],
    migrated: false,
    search: "ni",
    match: "contains",
    sort: "created",
    order: "asc",
    dedupe: "registration",
    limit: 10,
    cursor: "c",
    includeTotal: true
  }),
  Indexer.getNamesForAddress({ address: nick, relation: "formerOwner", expiresAfter: 1n, expiresBefore: 2n }),
  Indexer.getNamesForAddress({ address: nick, relation: "resolvesTo", coin: "evm" }),
  Indexer.getSubnames({
    name: "nick.eth",
    search: "a",
    match: "prefix",
    sort: "registered",
    order: "desc",
    includeExpired: false,
    limit: 10,
    cursor: "c"
  }),
  Indexer.getHistory({
    name: "nick.eth",
    ...history,
    scope: "registration",
    includeChildRegistrations: true,
    includeTotal: true
  }),
  Indexer.getHistory({
    address: nick,
    ...history,
    relation: ["owner", "roleHolder"],
    order: "asc",
    includeTotal: true
  }),
  Indexer.getEvents({
    name: "nick.eth",
    address: nick,
    resolver,
    contract: resolver.address,
    registrationId: "r",
    fromBlock: 1n,
    toBlock: 2n,
    ...history,
    includeData: false,
    includeTotal: true
  }),
  Indexer.search({ query: "nick", match: "contains", namespace: "ens", limit: 10, cursor: "c" }),
  Indexer.getNamesByExpiry({
    windows: [{ after: 1n, before: 2n }],
    graceWindows: [{ after: 1n, before: 2n }],
    authority: "ensV2",
    parent: "eth",
    sort: "graceEnd",
    order: "asc",
    limit: 10
  }),
  Indexer.getNamesByExpiry({ expiresAfter: 1n, expiresBefore: 2n, graceEndsAfter: 1n, graceEndsBefore: 2n }),
  Indexer.getPrimaryName({ address: nick, source: "verified" }),
  Indexer.getRecords({ name: "nick.eth", keys: ["avatar", "addr:60"], values: true, source: "auto" }),
  Indexer.getRecords({ name: "nick.eth", resolver, keys: ["avatar"] }),
  Indexer.getPermissions({ name: "nick.eth", includeLineage: true, limit: 10, cursor: "c" }),
  Indexer.getPermissions({ registry: resolver }),
  Indexer.getRegistry({ ...resolver, includeCounts: true }),
  Indexer.getRegistryLabels({ ...resolver, owner: nick, limit: 10, cursor: "c" }),
  Indexer.getResolver({ ...resolver, limit: 10, cursor: "c" }),
  Indexer.getResolverLinks({ ...resolver, limit: 10, cursor: "c" }),
  Indexer.getResolverRoles({ ...resolver, limit: 10, cursor: "c" }),
  Indexer.getResolvers({ roleHolder: nick, chainId: 1, limit: 10, cursor: "c" })
]

const Metadata = Schema.Record(
  Schema.String,
  Schema.Struct({ sha256: Schema.String, build: Schema.NullOr(Schema.String) })
)

describe("Indexer OpenAPI", () => {
  it.effect("decodes every recorded answer with its route's wire Schema", () =>
    Effect.gen(function*() {
      for (const [indexer, name, data] of routes) {
        const decoded = yield* Wire.decode(Wire.envelope(data), fixture(indexer, name), { indexer, route: name })

        assert.isDefined(decoded.data, `${indexer}/${name}`)
      }
    }))

  it.effect("pins each OpenAPI snapshot by the hash in its metadata", () =>
    Effect.gen(function*() {
      const read = (file: string) =>
        readFileSync(new URL(`../fixtures/indexer/openapi/${file}`, import.meta.url), "utf8")
      const metadata = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Metadata))(read("metadata.json"))

      for (const [indexer, { sha256 }] of Object.entries(metadata)) {
        const digest = yield* Effect.promise(() =>
          crypto.subtle.digest("SHA-256", new TextEncoder().encode(read(`${indexer}.json`)))
        )

        assert.strictEqual(Buffer.from(digest).toString("hex"), sha256, indexer)
      }
    }))

  it.effect("sends only the parameters and values bigname's OpenAPI declares for each route", () =>
    Effect.gen(function*() {
      const server = yield* makeFakeIndexer()
      const spec = JSON.parse(
        readFileSync(new URL("../fixtures/indexer/openapi/bigname.json", import.meta.url), "utf8")
      ) as OpenApi
      const routes = Object.entries(spec.paths).map(([template, operations]) => ({
        pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/]+")}$`),
        parameters: Object.values(operations)[0]?.parameters ?? []
      }))

      // The fake indexer answers 404 to every read; only the requests matter here.
      yield* Effect.forEach(reads, (read) => Effect.ignore(read)).pipe(
        Effect.provide(layerWith(IndexerBigname.make({ url: server.url })))
      )

      const problems = server.requests.flatMap(({ path, query }) => {
        const route = routes.find(({ pattern }) => pattern.test(path))
        if (route === undefined) return [`${path}: no such route`]

        return [...query.entries()].flatMap(([name, value]) => {
          const parameter = route.parameters.map((p) => resolve(spec, p)).find((p) => p.name === name)
          if (parameter === undefined) return [`${path}: ${name} is not a parameter`]

          const schema = resolve(spec, parameter.schema ?? {})
          const allowed = schema.enum ?? resolve(spec, schema.items ?? {}).enum
          const values = schema.type === "array" ? value.split(",") : [value]

          return allowed === undefined
            ? []
            : values.filter((v) => !allowed.includes(v)).map((v) => `${path}: ${name}=${v} is not allowed`)
        })
      })

      assert.isAtLeast(server.requests.length, reads.length)
      assert.deepStrictEqual(problems, [])
    }))
})

interface Schemaish {
  readonly $ref?: string
  readonly name?: string
  readonly type?: string
  readonly enum?: ReadonlyArray<string>
  readonly items?: Schemaish
  readonly schema?: Schemaish
}

interface OpenApi {
  readonly paths: Readonly<Record<string, Readonly<Record<string, { readonly parameters?: ReadonlyArray<Schemaish> }>>>>
}

// Follows `$ref`s within the document.
const resolve = (spec: OpenApi, node: Schemaish): Schemaish =>
  node.$ref === undefined
    ? node
    : resolve(
      spec,
      node.$ref.split("/").slice(1).reduce<unknown>(
        (at, key) => (at as Record<string, unknown>)[key],
        spec
      ) as Schemaish
    )
