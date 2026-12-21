import { assert } from "@effect/vitest"
import { Dns, Ensforge } from "@ensforge/sdk/effect"
import { parseDnskey, parseSignedSet } from "@ensforge/sdk/internal/dns/wire"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { http } from "viem"

import { Captured } from "../../devnet/index.ts"
import { recordedGateways } from "../captured.test-utils.ts"

// A client on a captured network with its real deployment. The captured state holds only what the recorded
// resolutions read, and the gateways answer only the recorded lookups: the DNSSEC proofs of `ens.domains` (mainnet)
// and `gregskril.com` (Sepolia), as their DNS TLD resolvers asked for them.
const capturedClient = (network: "mainnet" | "sepolia") =>
  Effect.map(
    Devnet.chain(Captured, network),
    (chain) =>
      Ensforge.layer({ chain: chain.chain, transports: { [chain.chainId]: http(chain.rpcUrl) }, publicRpc: false })
  )

DevnetTest.layer(Captured)("DNS reads against mainnet's and Sepolia's real contracts and gateways", (it) => {
  it.layer(recordedGateways)((it) => {
    it.effect(
      "reads ENS1 records from real DNSSEC gateway proofs without verifying them, where resolution fails on-chain",
      () =>
        Effect.gen(function*() {
          const [mainnet, sepolia] = yield* Effect.all([capturedClient("mainnet"), capturedClient("sepolia")])

          const domains = yield* Dns.getOffchainResolver({ name: "ens.domains" }).pipe(Effect.provide(mainnet))
          const gregskril = yield* Dns.getOffchainResolver({ name: "gregskril.com" }).pipe(Effect.provide(sepolia))

          // `gregskril.com` names a resolver, though resolving it fails: its proof no longer verifies on-chain.
          assert.isNull(domains)
          assert.deepStrictEqual(gregskril, { resolver: "0x35b920d4329C5797727Af8b15358b43509e5E237", context: null })
        }),
      { meta: { cases: ["M:F3"] } }
    )

    it.effect(
      "verifies a real _ens proof against mainnet's DNSSEC oracle across the root KSK rollover, both KSKs published",
      () =>
        Effect.gen(function*() {
          const mainnet = yield* capturedClient("mainnet")

          const [status, proof] = yield* Effect.all([
            Dns.getStatus({ name: "ens.domains" }),
            Dns.getProof({ name: "ens.domains" })
          ]).pipe(Effect.provide(mainnet))
          // The secure entry points (flags 257) among the root's DNSKEYs, by key tag.
          const rootKeys = Result.getOrThrow(parseSignedSet(proof.rrsets[0]!.rrset)).records
          const ksks = rootKeys.map((key) => Result.getOrThrow(parseDnskey(key.data))).filter((key) =>
            key.flags === 257
          )
            .map((key) => key.keyTag)

          assert.includeMembers(ksks, [20326, 38696])
          assert.deepStrictEqual([status.proofValid, status.action], [true, "none"])
        }),
      { meta: { cases: ["D13"] } }
    )

    it.effect(
      "diagnoses each zone of a real proof, and Sepolia's root as signed by a key the oracle anchors no longer name",
      () =>
        Effect.gen(function*() {
          const [mainnet, sepolia] = yield* Effect.all([capturedClient("mainnet"), capturedClient("sepolia")])

          const domains = yield* Dns.diagnose({ name: "ens.domains" }).pipe(Effect.provide(mainnet))
          const gregskril = yield* Dns.diagnose({ name: "gregskril.com" }).pipe(Effect.provide(sepolia))

          const root = gregskril.zones[0]
          assert.deepStrictEqual(domains.zones.map(({ zone, verified }) => [zone, verified]), [
            [".", true],
            ["domains", true],
            ["ens.domains", true]
          ])
          assert.strictEqual(domains.verdict, "valid")
          assert.deepStrictEqual(
            [gregskril.verdict, gregskril.problem?.zone, gregskril.problem?.type, gregskril.problem?.error],
            ["proof-invalid", ".", "DNSKEY", "NoMatchingProof"]
          )
          assert.notInclude(root?.ds.map(({ keyTag }) => keyTag), root?.signatures[0]?.keyTag)
        }),
      { meta: { cases: ["D13"] } }
    )
  })
})
