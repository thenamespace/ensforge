import { assert } from "@effect/vitest"
import { Name } from "@ensforge/sdk/effect"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { getAddress } from "viem"

import { indexedClient, IndexedName, read } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

const Status = Schema.Struct({
  data: Schema.Struct({
    status: Schema.String,
    chains: Schema.Record(
      Schema.String,
      Schema.Struct({ latest_block: Schema.Number, indexed_block: Schema.NullOr(Schema.Number), status: Schema.String })
    )
  })
})

DevnetTest.layer(Indexed)("bigname on the Indexed devnet", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect("reports the devnet's head as indexed", () =>
      Effect.gen(function*() {
        const { l1 } = yield* indexedClient
        const head = yield* l1.use((client) => client.getBlockNumber())

        const status = Option.getOrThrow(yield* read("/v1/status", Status))

        assert.strictEqual(status.data.status, "ready")
        assert.deepStrictEqual(status.data.chains[String(l1.chainId)], {
          latest_block: Number(head),
          indexed_block: Number(head),
          status: "ready"
        })
      }).pipe(Effect.provide(FetchHttpClient.layer)))

    it.effect("serves an unwrapped name's registrant, manager, resolver and expiry as the chain holds them", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* indexedClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.manager")
        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        const answer = Option.getOrThrow(yield* read(`/v1/names/${fixture.name}`, IndexedName))

        assert.strictEqual(answer.data.authority, "ens_v1")
        assert.strictEqual(answer.data.status, "active")
        assert.strictEqual(getAddress(answer.data.owner ?? ""), state.owner)
        assert.strictEqual(getAddress(answer.data.manager ?? ""), state.manager)
        assert.strictEqual(getAddress(answer.data.ens_v1?.resolver?.address ?? ""), state.resolver)
        assert.strictEqual(BigInt(answer.data.ens_v1?.expires_at ?? 0), state.expiry)
      }).pipe(Effect.provide(FetchHttpClient.layer)))
  })
})
