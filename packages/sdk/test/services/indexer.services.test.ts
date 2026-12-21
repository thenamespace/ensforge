import { assert } from "@effect/vitest"
import { Indexer, Name, Records, Resolver, Role, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { days } from "@ensforge/testing/internal/fixtures/durations"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Stream from "effect/Stream"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

// What bigname serves after writes that change a name's lifecycle, token, records or subname list, as ensforge's
// indexer reads map it. Nothing reverts in this lane: each test writes its own subnames of `sub.v2-parent.eth` (alice
// holds every role at the root of its registry) under labels no other test uses, or a fixture no other test changes.
DevnetTest.layer(Indexed)("bigname after writes", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "serves an unregistered subname as released at once, with the expiry it was scheduled to have",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { timestamp } = yield* l1.use((client) => client.getBlock())
          const name = "unregistered.sub.v2-parent.eth"
          const expiry = timestamp + days(365n)
          yield* Write.send(Subname.create({ name, resolver: null, expiry })).pipe(Effect.provide(layer))

          yield* Write.send(Subname.remove({ name })).pipe(Effect.provide(layer))
          yield* bigname.waitForIndexed()
          const indexed = yield* Indexer.getName({ name }).pipe(Effect.provide(layer))
          const chain = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.strictEqual(chain.status, "available")
          assert.strictEqual(indexed?.status, "released")
          assert.strictEqual(indexed?.expiresAt, expiry)
        }),
      { meta: { cases: ["I02"] } }
    )

    it.effect(
      "serves a write once waitForBlock has seen the block of its receipt",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* indexedSigner(Accounts.alice)
          const name = "waited.sub.v2-parent.eth"
          const { receipts } = yield* Write.send(Subname.create({ name, resolver: null })).pipe(Effect.provide(layer))
          const blockNumber = receipts[receipts.length - 1]!.blockNumber

          const status = yield* Indexer.waitForBlock({ blockNumber }).pipe(Effect.provide(layer))
          const indexed = yield* Indexer.getName({ name }).pipe(Effect.provide(layer))

          assert.isAtLeast(Number(status.indexed), Number(blockNumber))
          assert.strictEqual(indexed?.name, name)
        }),
      { meta: { cases: ["I21"] } }
    )

    it.effect(
      "serves a regenerated token's new ID under the same registration ID",
      () =>
        Effect.gen(function*() {
          const { layer, bigname } = yield* indexedSigner(Accounts.alice)
          const name = "regenerated.sub.v2-parent.eth"
          yield* Write.send(Subname.create({ name, resolver: null })).pipe(Effect.provide(layer))
          yield* bigname.waitForIndexed()
          const before = yield* Indexer.getName({ name }).pipe(Effect.provide(layer))

          // Granting a role in the regeneration set burns the token and mints it again under a new ID.
          yield* Write.send(
            Role.grant({ target: "registry", name, grantee: Accounts.carol.address, roles: ["setResolver"] })
          )
            .pipe(Effect.provide(layer))
          yield* bigname.waitForIndexed()
          const after = yield* Indexer.getName({ name }).pipe(Effect.provide(layer))
          const chain = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.notStrictEqual(before?.tokenId, after?.tokenId)
          assert.strictEqual(after?.tokenId, chain.tokenId)
          assert.isNotNull(before?.registrationId ?? null)
          assert.strictEqual(after?.registrationId, before?.registrationId)
        }),
      { meta: { cases: ["I08"] } }
    )

    it.effect(
      "never serves records again once the resolver cleared them or the name moved to another resolver",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("records.avatar.https")

          // A clear bumps the resolver's record version for the name: every record before it is gone.
          yield* Write.send(Records.set({ name, clear: true, texts: { url: "https://cleared.example" } }))
            .pipe(Effect.provide(layer))
          yield* bigname.waitForIndexed()
          const cleared = yield* Indexer.getRecords({ name }).pipe(Effect.provide(layer))
          const { value } = yield* Write.send(Resolver.deploy()).pipe(Effect.provide(layer))
          yield* Write.send(Records.set({ name, resolver: value.resolver, texts: { note: "moved" } }))
            .pipe(Effect.provide(layer))
          yield* bigname.waitForIndexed()
          const moved = yield* Indexer.getRecords({ name }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(cleared?.texts, { url: "https://cleared.example" })
          assert.deepStrictEqual(cleared?.addresses, {})
          assert.strictEqual(moved?.resolver?.address, value.resolver)
          assert.deepStrictEqual(moved?.texts, { note: "moved" })
          assert.deepStrictEqual(moved?.addresses, {})
        }),
      { meta: { cases: ["I12"] } }
    )

    it.effect(
      "pages on from the cursor's position, so a row that moves past it while paging comes again",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { timestamp } = yield* l1.use((client) => client.getBlock())
          const names = ["drift-a", "drift-b", "drift-c"]
          yield* Effect.forEach(names, (label, index) =>
            Write.send(
              Subname.create({
                name: `${label}.sub.v2-parent.eth`,
                resolver: null,
                expiry: timestamp + days(BigInt(index + 1))
              })
            ).pipe(Effect.provide(layer)))
          yield* bigname.waitForIndexed()

          // Pages load one at a time: the first one is in hand when `drift-a` is renewed past the others.
          const pages = yield* Indexer.paginate(
            Indexer.getSubnames,
            {
              name: "sub.v2-parent.eth",
              search: "drift-",
              match: "prefix",
              sort: "expiry",
              order: "asc",
              limit: 1
            } as const
          ).pipe(
            Stream.mapEffect((page) =>
              page.items[0]?.name === "drift-a.sub.v2-parent.eth" && page.cursor !== null
                ? Write.send(Subname.update({ name: "drift-a.sub.v2-parent.eth", expiry: timestamp + days(10n) })).pipe(
                  Effect.andThen(bigname.waitForIndexed()),
                  Effect.as(page)
                )
                : Effect.succeed(page)
            ),
            Stream.runCollect,
            Effect.provide(layer)
          )

          assert.deepStrictEqual(
            Arr.flatMap(pages, (page) => page.items.map((item) => item.name)),
            ["drift-a", "drift-b", "drift-c", "drift-a"].map((label) => `${label}.sub.v2-parent.eth`)
          )
        }),
      { meta: { cases: ["I16"] } }
    )

    it.effect(
      "leaves out released subnames and subnames past their expiry when asked to",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* indexedSigner(Accounts.alice)
          const { name: lapsed } = yield* l1.fixtures.byId("v1.wrapped.sub.expired-emancipated")
          const { name: stale, facts } = yield* l1.fixtures.byId("v1.wrapped.sub.expired")
          const parent = String(facts["parent"])

          const all = yield* Indexer.getSubnames({ name: parent, limit: 200 }).pipe(Effect.provide(layer))
          const live = yield* Indexer.getSubnames({ name: parent, limit: 200, includeExpired: false }).pipe(
            Effect.provide(layer)
          )

          const listed = Arr.map(all.items, (item) => item.name)
          // An expired emancipated subname is released; an expired parent-controlled one keeps its holder, so bigname
          // calls it active (W09), and only its passed expiry leaves it out.
          assert.deepStrictEqual(
            Arr.map(
              Arr.filter(all.items, (item) => item.name === lapsed || item.name === stale),
              (item) => item.status
            ),
            ["released", "active"]
          )
          assert.deepStrictEqual(
            Arr.map(live.items, (item) => item.name),
            Arr.filter(listed, (name) => name !== lapsed && name !== stale)
          )
        }),
      { meta: { cases: ["I18"] } }
    )
  })
})
