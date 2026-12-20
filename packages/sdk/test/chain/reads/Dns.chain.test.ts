import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Dns } from "@ensforge/sdk/effect"
import { Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { bytesToHex, concat, encodeFunctionData, keccak256, namehash, numberToHex, size, stringToHex } from "viem"
import { packetToBytes } from "viem/ens"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

// A port nothing listens on: a request to it fails at once.
const unreachable = "http://127.0.0.1:9/"

DevnetTest.layer(Mainnet)("DNS reads on the Mainnet devnet", (it) => {
  it.effect(
    "reads a gasless DNS name's ENS1 resolver and context from the DNSSEC gateway",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const offchain = yield* Dns.getOffchainResolver({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(offchain, {
          resolver: factAddress(fixture.facts, "resolver"),
          context: `a[60]=${accounts.alice.address} t[url]=https://ensforge.com/dns`
        })
      }),
    { meta: { cases: ["D04", "M:C5"] } }
  )

  it.effect(
    "tries the gateways passed in order, past one that fails",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")

        const offchain = yield* Dns.getOffchainResolver({
          name: fixture.name,
          gatewayUrls: [unreachable, l1.gateways.routeUrl("dns")]
        }).pipe(Effect.provide(layer))

        assert.strictEqual(offchain?.resolver, factAddress(fixture.facts, "resolver"))
      }),
    { meta: { cases: ["M:F5"] } }
  )

  it.effect(
    "fails every gateway read with GatewayRequestFailed when the gateway answers HTTP 500, its URL left out",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain")
        const name = fixture.name

        const errors = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "fail")

          return yield* Effect.all([
            Effect.flip(Dns.getStatus({ name })),
            Effect.flip(Dns.getProof({ name })),
            Effect.flip(Dns.getOffchainResolver({ name }))
          ])
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.deepStrictEqual(
          errors.map((error) => [error._tag, error.reason._tag, error.operation, error.ensName, error.isRetryable]),
          ["Dns.getStatus", "Dns.getProof", "Dns.getOffchainResolver"].map((operation) => [
            "GatewayError",
            "GatewayRequestFailed",
            operation,
            name,
            true
          ])
        )
        for (const error of errors) {
          assert.include(error.message, "HTTP 500")
          assert.notInclude(error.message, "127.0.0.1")
        }
      }),
    { meta: { cases: ["D14"] } }
  )

  it.effect("stops a read waiting on a DNSSEC gateway that never answers when the read is interrupted", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("dns.offchain")

      const read = yield* Effect.gen(function*() {
        yield* l1.gateways.override("dns", "hang")

        return yield* Dns.getOffchainResolver({ name: fixture.name }).pipe(Effect.timeoutOption("1 second"))
      }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

      assert.isTrue(Option.isNone(read))
    }))

  it.effect(
    "reads a name's DNS record sets and zonehash from its resolver, owner names in any case, until cleared",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.imported")
        const resolver = factAddress(fixture.facts, "resolver")
        const node = namehash(fixture.name)
        const text = stringToHex("v=spf1 -all")
        // One TXT record in wire format: the owner name, TYPE 16, CLASS IN, a TTL of 3600, then the data.
        const record = concat([
          bytesToHex(packetToBytes(fixture.name)),
          numberToHex(16, { size: 2 }),
          numberToHex(1, { size: 2 }),
          numberToHex(3600, { size: 4 }),
          numberToHex(size(text) + 1, { size: 2 }),
          numberToHex(size(text), { size: 1 }),
          text
        ])
        const zonehash = keccak256(record)
        const write = (functionName: "setDNSRecords" | "setZonehash", value: `0x${string}`) =>
          l1.send({
            account: accounts.alice,
            to: resolver,
            data: encodeFunctionData({ abi: Abis.v1.publicResolver, functionName, args: [node, value] })
          })

        // The same RRset with no data, which clears it (ENSIP-6).
        const clear = concat([
          bytesToHex(packetToBytes(fixture.name)),
          numberToHex(16, { size: 2 }),
          numberToHex(1, { size: 2 }),
          numberToHex(3600, { size: 4 }),
          numberToHex(0, { size: 2 })
        ])

        const [before, after, cleared] = yield* Effect.gen(function*() {
          const query = {
            name: fixture.name,
            records: [{ name: fixture.name.toUpperCase(), type: 16 }, { name: fixture.name, type: 1 }]
          }
          const before = yield* Dns.getRecords(query)
          yield* write("setDNSRecords", record)
          yield* write("setZonehash", zonehash)
          const after = yield* Dns.getRecords(query)
          yield* write("setDNSRecords", clear)

          return [before, after, yield* Dns.getRecords(query)] as const
        }).pipe(Snapshot.isolated(Mainnet), Effect.provide(layer))

        assert.deepStrictEqual(before, {
          resolver,
          zonehash: null,
          records: [
            { name: fixture.name.toUpperCase(), type: 16, data: null },
            { name: fixture.name, type: 1, data: null }
          ]
        })
        assert.deepStrictEqual(after, {
          resolver,
          zonehash,
          records: [
            { name: fixture.name.toUpperCase(), type: 16, data: record },
            { name: fixture.name, type: 1, data: null }
          ]
        })
        assert.deepStrictEqual(cleared.records, before.records)
      }),
    { meta: { cases: ["K32"] } }
  )

  it.effect("reads every queried record set as missing for a name without a resolver", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("dns.offchain")

      const result = yield* Dns.getRecords({ name: fixture.name, records: [{ name: fixture.name, type: 16 }] }).pipe(
        Effect.provide(layer)
      )

      assert.deepStrictEqual(result, {
        resolver: null,
        zonehash: null,
        records: [{ name: fixture.name, type: 16, data: null }]
      })
    }))
})
