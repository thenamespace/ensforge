import { assert, describe, it } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { Dns, Ensforge } from "@ensforge/sdk/effect"
import { offchainResolversOf, ownerOf } from "@ensforge/sdk/internal/dns/txt"
import { parseSignedSet, txtStrings } from "@ensforge/sdk/internal/dns/wire"
import { txtProof } from "@ensforge/testing/internal/fixtures/builders/dnssec"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { http } from "viem"
import { mainnet } from "viem/chains"

const resolver = "0x231b0Ee14048e9dCcD1d247744d114a4EB5E8E63"
const owner = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"

describe("Dns", () => {
  describe("TXT records", () => {
    it("reads the owner from the first a=0x… string of any record, lowercase addresses included", () => {
      const records = [["v=spf1 -all"], ["a=0xnot-an-address"], ["note", `a=${owner.toLowerCase()}`]]

      const found = ownerOf(records)

      assert.strictEqual(found, owner)
      assert.isNull(ownerOf([["v=spf1 -all"]]))
    })

    it(
      "reads ENS1 records in order, with or without context, and skips the others",
      { meta: { cases: ["D04"] } },
      () => {
        const records = [
          ["nonsense"],
          ["ENS1 "],
          [`ENS1 ${resolver.toLowerCase()} a[60]=${owner} t[url]=https://example.com`],
          ["ENS1 resolver.eth"]
        ]

        const found = offchainResolversOf(records)

        assert.deepStrictEqual(found, [
          { resolver, context: `a[60]=${owner} t[url]=https://example.com` },
          { resolver: "resolver.eth", context: null }
        ])
      }
    )

    it("joins an ENS1 record DNS split into several strings", { meta: { cases: ["D19"] } }, () => {
      const context = `t[notice]=${"x".repeat(300)} a[60]=${owner}`
      const text = `ENS1 ${resolver} ${context}`
      const [, txt] = txtProof("example.com", [text], 1_700_000_000)
      const [record] = Result.getOrThrow(parseSignedSet(txt!.rrset)).records

      const strings = Result.getOrThrow(txtStrings(record!.data))
      const found = offchainResolversOf([strings])

      assert.deepStrictEqual(strings.map((string) => string.length), [255, text.length - 255])
      assert.deepStrictEqual(found, [{ resolver, context }])
    })
  })

  describe("wire format", () => {
    it("reads a signed RRSet's covered type, signature times and records, owner names in lowercase", () => {
      const [rootKeys, txt] = txtProof("Example.COM", ["a=0x00", "b"], 1_700_000_000)

      const keys = Result.getOrThrow(parseSignedSet(rootKeys!.rrset))
      const signed = Result.getOrThrow(parseSignedSet(txt!.rrset))

      assert.deepStrictEqual([keys.typeCovered, keys.records.length], [48, 3])
      assert.deepStrictEqual(
        [signed.typeCovered, signed.inception, signed.expiration],
        [16, 1_700_000_000, 1_700_000_000 + 28 * 86_400]
      )
      assert.deepStrictEqual(
        signed.records.map((record) => [record.name, record.type, Result.getOrThrow(txtStrings(record.data))]),
        [["example.com", 16, ["a=0x00"]], ["example.com", 16, ["b"]]]
      )
    })

    it("fails with GatewayResponseInvalid on truncated data", () => {
      const [, txt] = txtProof("example.com", ["a=0x00"], 1_700_000_000)

      const signed = parseSignedSet(txt!.rrset.slice(0, -4) as `0x${string}`)
      const strings = txtStrings(new Uint8Array([5, 0x61]))

      assert.isTrue(Result.isFailure(signed) && signed.failure._tag === "GatewayResponseInvalid")
      assert.isTrue(Result.isFailure(strings) && strings.failure._tag === "GatewayResponseInvalid")
    })
  })

  describe("gateway reads", () => {
    // A transport that counts requests; nothing listens on the port, so a sent request would fail.
    let requests = 0
    const { dns: _, ...v2 } = Deployments.mainnet.v2!
    const layer = Ensforge.layer({
      chain: mainnet,
      deployment: { ...Deployments.mainnet, v2 },
      transports: { [mainnet.id]: http("http://127.0.0.1:9", { onFetchRequest: () => void requests++ }) },
      publicRpc: false
    })

    it.effect(
      "fail with UnsupportedOnDeployment before any request without a DNSSEC gateway",
      () =>
        Effect.gen(function*() {
          requests = 0

          const errors = yield* Effect.all([
            Effect.flip(Dns.getStatus({ name: "example.com" })),
            Effect.flip(Dns.getProof({ name: "example.com" })),
            Effect.flip(Dns.getOffchainResolver({ name: "example.com", gatewayUrls: [] }))
          ]).pipe(Effect.provide(layer))

          assert.deepStrictEqual(
            errors.map((error) => [error._tag, error.reason._tag, error.operation]),
            [
              ["ConfigError", "UnsupportedOnDeployment", "Dns.getStatus"],
              ["ConfigError", "UnsupportedOnDeployment", "Dns.getProof"],
              ["ConfigError", "UnsupportedOnDeployment", "Dns.getOffchainResolver"]
            ]
          )
          assert.strictEqual(requests, 0)
        }),
      { meta: { cases: ["D14"] } }
    )

    it.effect("fail with InvalidName before any request for a name outside DNS", () =>
      Effect.gen(function*() {
        requests = 0

        const errors = yield* Effect.all([
          Effect.flip(Dns.getStatus({ name: "nick.eth", gatewayUrls: ["http://127.0.0.1:9"] })),
          Effect.flip(Dns.getProof({ name: "x.addr.reverse", gatewayUrls: ["http://127.0.0.1:9"] })),
          Effect.flip(Dns.getOffchainResolver({ name: "a..com", gatewayUrls: ["http://127.0.0.1:9"] }))
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          errors.map((error) => [error._tag, error.reason._tag]),
          Array.from({ length: 3 }, () => ["InputError", "InvalidName"])
        )
        assert.strictEqual(requests, 0)
      }))
  })
})
