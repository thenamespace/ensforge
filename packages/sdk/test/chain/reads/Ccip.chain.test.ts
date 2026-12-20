import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { PrimaryName, Records } from "@ensforge/sdk/effect"
import { Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { offchainAddress, unavailableKey } from "../../devnet/modules/ensGateways/l2Answers.ts"
import { mainnetClient } from "./reads.test-utils.ts"

DevnetTest.layer(Mainnet)("CCIP-Read on the Mainnet devnet", (it) => {
  it.effect(
    "reads an off-chain DNS name's records through its gateway, as the resolver answers them unencoded",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const records = yield* Records.get({ name: fixture.name, texts: ["url"], addresses: ["eth"] }).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(records.texts, { url: "https://ensforge.com/dns" })
        assert.deepStrictEqual(records.addresses, { eth: accounts.alice.address })
      }),
    { meta: { cases: ["M:B10"] } }
  )

  it.effect(
    "fails with GatewayRequestFailed when the gateway answers HTTP 500, without strict too",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const error = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "fail")

          return yield* Effect.flip(Records.getText({ name: fixture.name, key: "url" }))
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "GatewayRequestFailed"])
      }),
    { meta: { cases: ["X01", "M:B11"] } }
  )

  it.effect(
    "stops a read waiting on a gateway that never answers when the read is interrupted",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const read = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "hang")

          return yield* Records.getText({ name: fixture.name, key: "url" }).pipe(Effect.timeoutOption("1 second"))
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.isTrue(Option.isNone(read))
      }),
    { meta: { cases: ["X12"] } }
  )
  it.effect(
    "follows lookups the Universal Resolver's upgradable proxy forwards as their sender",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")
        const proxy = l1.ensV2.universalResolver.address
        const implementation = yield* l1.use((client) =>
          client.readContract({ address: proxy, abi: Abis.v2.universalResolverProxy, functionName: "implementation" })
        )

        const url = yield* Records.getText({ name: fixture.name, key: "url" }).pipe(Effect.provide(layer))

        // The proxy calls its implementation, and reverts each lookup again with itself as the sender.
        assert.notStrictEqual(implementation, proxy)
        assert.strictEqual(url, "https://ensforge.com/dns")
      }),
    { meta: { cases: ["R32"] } }
  )
  it.effect(
    "reads a primary name whose forward name only a gateway answers, verified",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("primary.offchain-forward")

        const name = yield* PrimaryName.get({ address: factAddress(fixture.facts, "address"), strict: true }).pipe(
          Effect.provide(layer)
        )

        assert.strictEqual(name, fixture.name)
      }),
    { meta: { cases: ["P12"] } }
  )

  it.effect(
    "keeps the records a batch of lookups answered when the gateway fails one of them",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("primary.offchain-forward")

        const records = yield* Records.get({ name: fixture.name, texts: ["url", unavailableKey], addresses: ["eth"] })
          .pipe(Effect.provide(layer))

        assert.deepStrictEqual(records.texts, { url: "https://ensforge.com/offchain", [unavailableKey]: null })
        assert.deepStrictEqual(records.addresses, { eth: offchainAddress })
      }),
    { meta: { cases: ["X10"] } }
  )

  it.effect(
    "fails with GatewayResponseInvalid when the verifier rejects the gateway's proof of an L2 primary name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const read = PrimaryName.get({ address: accounts.alice.address, coin: { chainId: 10 }, strict: true }).pipe(
          Effect.provide(layer)
        )

        const verified = yield* read.pipe(Effect.flip)
        const rejected = yield* Effect.gen(function*() {
          yield* l1.gateways.override("l2PrimaryNames", "tamper")

          return yield* Effect.flip(read)
        }).pipe(Snapshot.isolated(Mainnet))

        // Untampered, the answer verifies: alice has no name on chain 10 here.
        assert.deepStrictEqual([verified._tag, verified.reason._tag], ["ResolverError", "PrimaryNameNotSet"])
        assert.deepStrictEqual([rejected._tag, rejected.reason._tag, rejected.isRetryable], [
          "GatewayError",
          "GatewayResponseInvalid",
          false
        ])
        assert.include(rejected.message, "a transport for chain 10")
      }),
    { meta: { cases: ["P32"] } }
  )
})
