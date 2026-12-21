import { assert } from "@effect/vitest"
import { Resolver } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { texts } from "@ensforge/testing/internal/fixtures/values"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { encodedString, textCall } from "@ensforge/testing/test/chain/chain.test-utils"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Resolver reads on the Mainnet devnet", (it) => {
  it.effect(
    "describes an ENSv1 public resolver ENSv2 reaches through the ENSv1 bridge",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")

        const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(info?.address, factAddress(fixture.facts, "resolver"))
        assert.strictEqual(info?.kind, "public-resolver")
        assert.strictEqual(info?.authorization, "owner")
        assert.strictEqual(info?.chainId, l1.chainId)
        assert.isFalse(info?.inherited)
        assert.isTrue(info?.serving)
        assert.isTrue(info?.profiles.text)
      }),
    { meta: { cases: ["M:B1", "M:B8"] } }
  )

  it.effect(
    "describes a resolver bound to the 2017 registry as read-only",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.frozen-2019")

        const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.strictEqual(info?.kind, "public-resolver")
        assert.strictEqual(info?.authorization, "none")
      }),
    { meta: { cases: ["M:B2"] } }
  )

  it.effect(
    "describes a name's own resolver ENSv2 no longer reaches as not serving",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped")

        const info = yield* Resolver.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.isNotNull(info)
        assert.isFalse(info?.serving)
      }),
    { meta: { cases: ["M:A2"] } }
  )

  it.effect(
    "describes a PermissionedResolver and the record set two linked names share",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const linked = yield* l1.fixtures.byId("records.v2.linked")

        const [info, link, target] = yield* Effect.all([
          Resolver.get({ name: linked.name }),
          Resolver.getLink({ name: linked.name }),
          Resolver.getLink({ name: String(linked.facts["target"]) })
        ]).pipe(Effect.provide(layer))

        assert.strictEqual(info?.kind, "permissioned-resolver")
        assert.strictEqual(info?.authorization, "roles")
        assert.strictEqual(link?.resolver, factAddress(linked.facts, "resolver"))
        assert.isNotNull(link)
        assert.deepStrictEqual(link, target)
      }),
    { meta: { cases: ["M:B5", "M:B7"] } }
  )

  it.effect("finds no link on a resolver that is not a PermissionedResolver, and fails with strict", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")

      const [link, error] = yield* Effect.all([
        Resolver.getLink({ name: fixture.name }),
        Effect.flip(Resolver.getLink({ name: fixture.name, strict: true }))
      ]).pipe(Effect.provide(layer))

      assert.isNull(link)
      assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "ResolverProfileUnsupported"])
    }))

  it.effect("finds no resolver for a name nothing serves, and fails with strict", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient
      const name = "never-registered-anywhere.eth"

      const [info, error] = yield* Effect.all([
        Resolver.get({ name }),
        Effect.flip(Resolver.get({ name, strict: true }))
      ]).pipe(Effect.provide(layer))

      assert.isNull(info)
      assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "ResolverNotFound"])
    }))

  it.effect("answers any resolver call through the Universal Resolver", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v2")

      const answer = yield* Resolver.resolve({ name: fixture.name, data: textCall(fixture.name, "url") }).pipe(
        Effect.provide(layer)
      )

      assert.strictEqual(answer.data, encodedString(texts.url))
    }))

  it.effect("fails with InvalidArgument for calldata shorter than a selector", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient

      const error = yield* Effect.flip(Resolver.resolve({ name: "nick.eth", data: "0x1234" })).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual([error._tag, error.reason._tag], ["InputError", "InvalidArgument"])
    }), { meta: { cases: ["R24"] } })
})
