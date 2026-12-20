import { assert, describe, it } from "@effect/vitest"
import * as Wire from "@ensforge/sdk/internal/indexer/wire/common"
import * as WireNames from "@ensforge/sdk/internal/indexer/wire/names"
import * as WireOther from "@ensforge/sdk/internal/indexer/wire/other"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { readFileSync } from "node:fs"

import { fixture } from "./indexer.test-utils.ts"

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
})
