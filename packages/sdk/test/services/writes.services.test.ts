import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Name, Records, Resolver, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData } from "viem"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

// Writes whose pre-sign checks only an indexer can answer, against bigname indexing the chain. Nothing reverts in this
// lane, so each test uses fixtures no other test here changes, and waits for bigname to index its own writes.
DevnetTest.layer(Indexed)("writes that ask bigname before signing", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect("refuses removing a subname that has subnames, unless orphaning them is allowed", () =>
      Effect.gen(function*() {
        const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
        const fixture = yield* l1.fixtures.byId("v1.subname")
        const parent = String(fixture.facts["parent"])
        yield* bigname.waitForIndexed()

        const refused = yield* Effect.flip(Write.prepare(Subname.remove({ name: parent }))).pipe(Effect.provide(layer))
        yield* Write.send(Subname.remove({ name: parent, allowOrphanedSubnames: true })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name: parent }).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "NameHasSubnames")
        assert.strictEqual(state.owner, null)
      }))

    it.effect(
      "revokes the roles other accounts hold when a transfer revokes delegates",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const fixture = yield* l1.fixtures.byId("v2.roles.revocable")
          const label = fixture.name.slice(0, fixture.name.indexOf("."))
          // Carol, who holds a role on the name, now also reads with every role of alice's.
          yield* l1.send({
            account: Accounts.alice,
            to: l1.ensV2.ethRegistry.address,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "setApprovalForAll",
              args: [Accounts.carol.address, true]
            })
          })
          yield* bigname.waitForIndexed()

          yield* Write.send(Name.transfer({ name: fixture.name, to: Accounts.bob.address, delegates: "revoke" })).pipe(
            Effect.provide(layer)
          )
          const tokenId = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV2.ethRegistry.address,
              abi: Abis.v2.permissionedRegistry,
              functionName: "findTokenId",
              args: [label]
            })
          )
          const delegated = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV2.ethRegistry.address,
              abi: Abis.v2.permissionedRegistry,
              functionName: "hasRoles",
              args: [tokenId, Roles.registry.setResolver, Accounts.carol.address]
            })
          )
          const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

          assert.isFalse(delegated)
          assert.strictEqual(state.owner, Accounts.bob.address)
        }),
      // The revoke regenerates the token: the transfer after it moves the new ID, not the one read at plan time.
      { meta: { cases: ["M:A24", "W25"] } }
    )

    it.effect("refuses handing over a resolver that another name points at, as the indexer lists it", () =>
      Effect.gen(function*() {
        const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
        const [owned, other] = yield* Effect.forEach(["v2.registered", "v2.regenerated"], l1.fixtures.byId)
        const { value } = yield* Write.send(Resolver.deploy()).pipe(Effect.provide(layer))
        yield* Write.send(Records.set({ name: owned.name, resolver: value.resolver, texts: { url: "https://a" } }))
          .pipe(Effect.provide(layer))
        // The other name keeps no records there: only the indexer sees it on the resolver.
        yield* Write.send(Resolver.set({ name: other.name, resolver: value.resolver })).pipe(Effect.provide(layer))
        yield* bigname.waitForIndexed()

        const refused = yield* Effect.flip(
          Write.prepare(Name.transfer({ name: owned.name, to: Accounts.bob.address, records: "handover" }))
        ).pipe(Effect.provide(layer))
        yield* Write.send(Resolver.set({ name: other.name, resolver: null })).pipe(Effect.provide(layer))
        yield* bigname.waitForIndexed()
        const plan = yield* Write.prepare(
          Name.transfer({ name: owned.name, to: Accounts.bob.address, records: "handover" })
        ).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "InvalidArgument")
        assert.notInclude(plan.warnings.map((warning) => warning.code), "RESOLVER_SHARING_UNCHECKED")
      }))
  })
})
