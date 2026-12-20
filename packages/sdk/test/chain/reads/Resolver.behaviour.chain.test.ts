import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Ensforge, Name, Records, Resolver, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, http, namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("Resolver and Universal Resolver behaviour on the Mainnet devnet", (it) => {
  it.effect(
    "reads a subname without a registry record through its parent's extended resolver, with no owner",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.wildcard")
        const child = String(fixture.facts["wildcardChild"])

        const [state, address] = yield* Effect.all([
          Name.get({ name: child }),
          Records.getAddress({ name: child, strict: true })
        ]).pipe(Effect.provide(layer))

        // In no registry, so no expiry: `external`, not `available`, because a parent's resolver serves it.
        assert.deepStrictEqual([state.owner, state.resolver, state.status, state.expiry], [
          null,
          null,
          "external",
          null
        ])
        assert.strictEqual(address, getAddress(String(fixture.facts["wildcardAddress"])))
      }),
    { meta: { cases: ["H25", "X15"] } }
  )

  it.effect(
    "describes ENSv2's PublicResolverV2 on a name the NameWrapper does not know, which refuses its owner's writes",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.public-resolver-v2.unknown")
        const resolver = factAddress(fixture.facts, "resolver")
        const write = Write.fromCalls({
          calls: [{
            to: resolver,
            data: encodeFunctionData({
              abi: Abis.v1.publicResolver,
              functionName: "setText",
              args: [namehash(fixture.name), "url", "https://ensforge.com"]
            })
          }]
        })

        const info = yield* Resolver.get({ name: fixture.name, strict: true }).pipe(Effect.provide(layer))
        const simulation = yield* Write.simulate(write).pipe(
          Effect.provide(Ensforge.layer({
            chain: l1.chain,
            transports: { [l1.chainId]: http(l1.rpcUrl) },
            deployment: toDeployment(l1),
            account: accounts.alice,
            publicRpc: false
          }))
        )

        assert.deepStrictEqual([info.address, info.kind], [resolver, "public-resolver-v2"])
        assert.isFalse(simulation.ok)
        assert.deepStrictEqual([simulation.steps[0]?.error?._tag, simulation.steps[0]?.error?.reason._tag], [
          "ChainError",
          "ContractReverted"
        ])
        // PublicResolverV2 finds owners through the NameWrapper's names: for a name it never wrapped, nobody may
        // write, its registrant included.
        assert.strictEqual(info.authorization, "none")
      }),
    { meta: { cases: ["M:B4", "R26"] } }
  )

  it.effect(
    "reads the profiles an old public resolver without multicall answers, and the rest as null",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.all([
          l1.fixtures.byId("resolver.frozen-2019"),
          l1.fixtures.byId("resolver.2020")
        ])

        const records = yield* Effect.forEach(fixtures, (fixture) =>
          Records.get({
            name: fixture.name,
            texts: ["url", "never-set"],
            addresses: ["eth", "btc"],
            contentHash: true,
            abi: true,
            pubkey: true
          })).pipe(Effect.provide(layer))

        assert.deepStrictEqual(records, [
          {
            resolver: factAddress(fixtures[0].facts, "resolver"),
            texts: { url: "https://2019.example", "never-set": null },
            addresses: { eth: accounts.alice.address, btc: null },
            contentHash: null,
            abi: null,
            pubkey: null
          },
          {
            resolver: factAddress(fixtures[1].facts, "resolver"),
            texts: { url: "https://2020.example", "never-set": null },
            addresses: { eth: accounts.alice.address, btc: null },
            contentHash: null,
            abi: null,
            pubkey: null
          }
        ])
      }),
    { meta: { cases: ["R12"] } }
  )

  it.effect(
    "fails with the lookup a registry reverts with during resolution, unwrapped from ResolutionError",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("resolver.registry-reverts")

        const [text, address] = yield* Effect.all([
          Effect.flip(Records.getText({ name: fixture.name, key: "url" })),
          Effect.flip(Records.getAddress({ name: fixture.name }))
        ]).pipe(Effect.provide(layer))

        // The Universal Resolver wraps the registry's OffchainLookup in ResolutionError: ensforge reports the lookup,
        // whose sender is the registry, as one no client may follow.
        for (const error of [text, address]) {
          assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "OffchainLookupInvalid"])
          assert.strictEqual("sender" in error.reason ? error.reason.sender : undefined, fixture.facts["registry"])
        }
      }),
    { meta: { cases: ["M:B16", "R19", "R20"] } }
  )

  it.effect(
    "finds no resolver for a subname whose parent's resolver is not extended, and fails with strict",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const parent = yield* l1.fixtures.byId("records.v1")
        const name = `never-created.${parent.name}`

        const [address, info, error] = yield* Effect.all([
          Records.getAddress({ name }),
          Resolver.get({ name }),
          Effect.flip(Records.getAddress({ name, strict: true }))
        ]).pipe(Effect.provide(layer))

        // The parent's PublicResolver holds records for the parent's node only: it must not answer for the subname.
        assert.deepStrictEqual([address, info], [null, null])
        assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "ResolverNotFound"])
      }),
    { meta: { cases: ["R02"] } }
  )

  it.effect(
    "reports an ENSv1 name's own resolver, not the ENSv1 bridge the Universal Resolver answers through",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v1")
        const resolver = factAddress(fixture.facts, "resolver")

        const [info, records] = yield* Effect.all([
          Resolver.get({ name: fixture.name, strict: true }),
          Records.get({ name: fixture.name, texts: ["url"] })
        ]).pipe(Effect.provide(layer))

        assert.notStrictEqual(resolver, l1.ensV2.ensV1Resolver.address)
        assert.deepStrictEqual([info.address, info.kind, records.resolver], [resolver, "public-resolver", resolver])
      }),
    { meta: { cases: ["F02", "R31"] } }
  )
})
