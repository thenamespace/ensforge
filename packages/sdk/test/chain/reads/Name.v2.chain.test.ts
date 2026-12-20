import { assert } from "@effect/vitest"
import { Name, Records, Resolver } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Name reads of ENSv2 registries, migration and DNS on the Mainnet devnet", (it) => {
  it.effect("reads a subname reserved without an owner whose expiry passed as available", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.reserved.lapsed")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.deepStrictEqual([state.kind, state.status, state.owner, state.available, state.registry], [
        "available",
        "available",
        null,
        true,
        factAddress(fixture.facts, "registry")
      ])
    }), { meta: { cases: ["O13"] } })

  it.effect(
    "reads a name re-registered after expiry as a new token and resource, without the old settings",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.re-registered")
        const tokenId = BigInt(String(fixture.facts["tokenId"]))

        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.notStrictEqual(tokenId, BigInt(String(fixture.facts["firstTokenId"])))
        assert.deepStrictEqual(
          [state.kind, state.status, state.owner, state.tokenId, state.resource, state.resolver, state.subregistry],
          ["v2-native", "registered", accounts.bob.address, tokenId, tokenId, null, null]
        )
      }),
    { meta: { cases: ["O17", "M:A17"] } }
  )

  it.effect("reads a name under a registry mounted twice the same through both parents", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.linked")
      const alias = String(fixture.facts["alias"])

      const [canonical, aliased] = yield* Effect.all([Name.get({ name: fixture.name }), Name.get({ name: alias })])
        .pipe(
          Effect.provide(layer)
        )

      assert.deepStrictEqual([canonical.owner, canonical.registry], [
        accounts.bob.address,
        factAddress(fixture.facts, "registry")
      ])
      assert.deepStrictEqual({ ...aliased, name: fixture.name }, canonical)
    }), { meta: { cases: ["O20"] } })

  it.effect(
    "reads a child of a subregistry its parent replaced as available in the new one",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.replaced-subregistry")

        const [state, info] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name })
        ])
          .pipe(Effect.provide(layer))

        assert.deepStrictEqual([state.kind, state.owner, state.registry], [
          "available",
          null,
          factAddress(fixture.facts, "registry")
        ])
        assert.isNull(info)
      }),
    { meta: { cases: ["O23"] } }
  )

  it.effect(
    "keeps serving an unmigrated ENSv1 name past its expiry while its ENSv2 reservation holds",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.grace")

        const [state, info] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name, strict: true })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual([state.protocol, state.status, state.reachable], ["v1", "grace", true])
        assert.deepStrictEqual([info.address, info.serving], [factAddress(fixture.facts, "resolver"), true])
      }),
    { meta: { cases: ["O30"] } }
  )

  it.effect(
    "fails once with ResolverNotFound for an ENSv1 name whose ENSv1 resolver bridges back to ENSv2",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.reserved.fallback-loop")

        const [state, info, records] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Resolver.get({ name: fixture.name, strict: true }),
          Effect.flip(Records.get({ name: fixture.name, texts: ["url"], strict: true }))
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual([state.kind, state.owner, state.reachable], [
          "v1-unwrapped",
          accounts.alice.address,
          true
        ])
        // The ENSv1 bridge finds the ENSv2 bridge as the name's ENSv1 resolver and gives up: one typed error, no loop.
        assert.deepStrictEqual([info.address, info.kind], [l1.ensV2.ensV2Resolver.address, "ens-v2-resolver"])
        assert.deepInclude(records, { _tag: "ResolverError" })
        assert.strictEqual(records.reason._tag, "ResolverNotFound")
      }),
    { meta: { cases: ["O24"] } }
  )

  it.effect("reports no expiry for an ENSv2 name registered until MAX_EXPIRY", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.subname.no-expiry")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      // `type(uint64).max` is "never", not a date in the year 584 billion.
      assert.deepStrictEqual([state.status, state.owner, state.expiry, state.gracePeriodEnd], [
        "registered",
        accounts.bob.address,
        null,
        null
      ])
    }), { meta: { cases: ["T13"] } })

  it.effect("reads the token ID a role change regenerated and the resource it kept", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.regenerated")
      const tokenId = BigInt(String(fixture.facts["tokenId"]))

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.notStrictEqual(tokenId, BigInt(String(fixture.facts["originalTokenId"])))
      assert.deepStrictEqual([state.owner, state.tokenId, state.resource], [
        accounts.alice.address,
        tokenId,
        BigInt(String(fixture.facts["resource"]))
      ])
    }), { meta: { cases: ["W24", "M:A25"] } })

  it.effect("reads the token holder as the owner of a name whose roles others hold", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("v2.roles")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.deepStrictEqual([state.status, state.owner, state.tokenId], [
        "registered",
        accounts.alice.address,
        BigInt(String(fixture.facts["tokenId"]))
      ])
    }), { meta: { cases: ["M:A24"] } })

  it.effect(
    "reads ENSv2 subnames in user registries at depth 2 and 3, with and without an expiry",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("v2.subnames")
        const parent = fixture.name.split(".").slice(1).join(".")

        const [sub, deep] = yield* Effect.forEach([parent, fixture.name], (name) => Name.get({ name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(
          [sub?.kind, sub?.owner, sub?.registry, sub?.subregistry, sub?.expiry, sub?.renewable],
          [
            "v2-native",
            accounts.alice.address,
            factAddress(fixture.facts, "parentRegistry"),
            factAddress(fixture.facts, "registry"),
            null,
            false
          ]
        )
        assert.deepStrictEqual(
          [deep?.kind, deep?.owner, deep?.registry, deep?.subregistry, deep?.tokenId, deep?.renewable],
          [
            "v2-native",
            accounts.bob.address,
            factAddress(fixture.facts, "registry"),
            null,
            BigInt(String(fixture.facts["tokenId"])),
            false
          ]
        )
        assert.isNotNull(deep?.expiry)
      }),
    { meta: { cases: ["M:A18", "H24"] } }
  )

  it.effect(
    "reads names migrated from the NameWrapper on ENSv2, and a locked name's child still on ENSv1",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const [unlocked, locked] = yield* Effect.forEach(
          ["migration.wrapped-unlocked", "migration.locked"],
          l1.fixtures.byId
        )
        const child = String(locked?.facts["child"])

        const [unlockedState, lockedState, childState] = yield* Effect.forEach(
          [unlocked?.name ?? "", locked?.name ?? "", child],
          (name) => Name.get({ name })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [unlockedState?.kind, unlockedState?.owner, unlockedState?.wrapped, unlockedState?.migrated],
          ["v2-migrated", accounts.alice.address, false, true]
        )
        assert.strictEqual(unlockedState?.resolver, factAddress(unlocked?.facts ?? {}, "resolver"))
        // Locked migration mounts a WrapperRegistry under the name for its ENSv1 children.
        assert.deepStrictEqual([lockedState?.kind, lockedState?.owner, lockedState?.subregistry], [
          "v2-migrated",
          accounts.alice.address,
          factAddress(locked?.facts ?? {}, "wrapperRegistry")
        ])
        assert.deepStrictEqual([childState?.kind, childState?.owner, childState?.reachable], [
          "v1-wrapped",
          accounts.bob.address,
          true
        ])
      }),
    { meta: { cases: ["M:A21", "M:A22"] } }
  )

  it.effect("extends a renewal in grace from the original expiry", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("registration.v2-renewed-in-grace")

      const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

      assert.strictEqual(state.status, "registered")
      assert.strictEqual(
        state.expiry,
        BigInt(String(fixture.facts["firstExpiry"])) + BigInt(String(fixture.facts["renewedBy"]))
      )
    }), { meta: { cases: ["T09"] } })

  it.effect(
    "reads the TLDs of each kind: eth and reverse on ENSv2, a DNS TLD on each protocol, and an unclaimed one",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const synced = yield* l1.fixtures.byId("dns.synced-tld")

        const [eth, reverse, org, com, arpa] = yield* Effect.forEach(
          ["eth", "reverse", synced.name, "com", "arpa"],
          (name) => Name.get({ name })
        ).pipe(Effect.provide(layer))
        const orgResolver = yield* Resolver.get({ name: synced.name, strict: true }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([eth, reverse, org, com, arpa].map((state) => [state?.kind, state?.status]), [
          ["v2-native", "registered"],
          ["v2-native", "registered"],
          ["v2-native", "registered"],
          ["v1-unwrapped", "registered"],
          ["available", "available"]
        ])
        assert.isNotNull(eth?.subregistry)
        // A TLD the TemporaryDNSRegistrar synced never expires.
        assert.deepStrictEqual([org?.owner, org?.expiry, org?.gracePeriodEnd, org?.renewable], [
          factAddress(synced.facts, "owner"),
          null,
          null,
          false
        ])
        assert.strictEqual(orgResolver.kind, "dns")
      }),
    { meta: { cases: ["M:C2", "D17"] } }
  )

  it.effect(
    "reads DNS names imported on ENSv1, wrapped or not, and resolves them through ENSv2's DNS TLD resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(["dns.imported", "dns.imported.wrapped"], l1.fixtures.byId)

        const reads = yield* Effect.forEach(fixtures, (fixture) =>
          Effect.all([
            Name.get({ name: fixture.name }),
            Records.getAddress({ name: fixture.name, strict: true }),
            Resolver.get({ name: fixture.name, strict: true })
          ])).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          reads.map(([state, address]) => [state.kind, state.owner, state.expiry, state.reachable, address]),
          [
            ["v1-unwrapped", accounts.alice.address, null, true, accounts.alice.address],
            // A name outside `.eth` wrapped without a parent setting its expiry never expires.
            ["v1-wrapped", accounts.bob.address, null, true, accounts.bob.address]
          ]
        )
        assert.deepStrictEqual(reads.map(([, , info]) => [info.address, info.serving]), [
          [factAddress(fixtures[0]?.facts ?? {}, "resolver"), true],
          [factAddress(fixtures[1]?.facts ?? {}, "resolver"), true]
        ])
      }),
    { meta: { cases: ["M:C4", "D15"] } }
  )

  it.effect("reads a name 35 labels deep", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("hierarchy.depth-33")

      const [state, info] = yield* Effect.all([
        Name.get({ name: fixture.name }),
        Resolver.get({ name: fixture.name, strict: true })
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual([state.kind, state.owner, state.reachable], [
        "v1-unwrapped",
        accounts.alice.address,
        true
      ])
      assert.deepStrictEqual([info.inherited, info.serving], [false, true])
    }), { meta: { cases: ["H13"] } })
})
