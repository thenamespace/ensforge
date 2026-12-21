import { assert, layer } from "@effect/vitest"
import { Dns } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"

import { liveClient } from "./live.test-utils.ts"

// Domains found on 2026-12-21 through the public bigname (`/v1/names/com/subnames`) and checked with the reads below.
// `gregskril.com` and `dnssecenabled.com` are DNSSEC-signed and imported on Sepolia, with an `_ens` TXT record naming
// their owner; `google.com` is not signed. These read live DNS: replace a domain here if its owner changes it.
const signed = "gregskril.com"
const signedOwner = "0x179A862703a4adfb29896552DF9e307980D19285"
const withResolver = "dnssecenabled.com"
const unsigned = "google.com"

layer(liveClient("dns"), { excludeTestServices: true })("DNS names on Sepolia", (it) => {
  it.effect("reads an imported signed domain's status and its _ens proof from the DNSSEC gateway", () =>
    Effect.gen(function*() {
      const status = yield* Dns.getStatus({ name: signed })
      const proof = yield* Dns.getProof({ name: signed })

      // Sepolia's DNSSEC oracle has no trust anchor for the root's current KSK (38696), so no proof verifies there.
      assert.deepInclude(status, {
        imported: true,
        owner: signedOwner,
        dnsOwner: signedOwner,
        proofValid: false,
        action: "proof-invalid"
      })
      assert.deepStrictEqual(proof.txt, [`a=${signedOwner}`])
      assert.isAbove(proof.rrsets.length, 1)
    }))

  it.effect("diagnoses a signed domain's proof down to the root key Sepolia's oracle does not anchor", () =>
    Effect.gen(function*() {
      const diagnosis = yield* Dns.diagnose({ name: signed })

      assert.strictEqual(diagnosis.verdict, "proof-invalid")
      assert.deepStrictEqual(diagnosis.zones.map((zone) => zone.zone), [".", "com", signed])
      assert.deepInclude(diagnosis.problem, { zone: ".", type: "DNSKEY", error: "NoMatchingProof" })
      assert.deepInclude(diagnosis.record, { name: `_ens.${signed}`, dnsOwner: signedOwner })
    }))

  it.effect("reads the ENSIP-17 off-chain resolver a signed domain names, and none for a domain without one", () =>
    Effect.gen(function*() {
      const named = yield* Dns.getOffchainResolver({ name: signed })
      const none = yield* Dns.getOffchainResolver({ name: withResolver })

      assert.deepStrictEqual(named, { resolver: "0x35b920d4329C5797727Af8b15358b43509e5E237", context: null })
      assert.isNull(none)
    }))

  it.effect("reads the on-chain resolver an imported domain set", () =>
    Effect.gen(function*() {
      const records = yield* Dns.getRecords({ name: withResolver })

      // An earlier build of ENSv1's public resolver on Sepolia (`legacyPublicResolvers` in `@ensforge/contracts`).
      assert.strictEqual(records.resolver, "0x8FADE66B79cC9f707aB26799354482EB93a5B7dD")
    }))

  it.effect("reads an unsigned domain as not imported, and diagnoses its missing _ens record", () =>
    Effect.gen(function*() {
      const status = yield* Dns.getStatus({ name: unsigned })
      const diagnosis = yield* Dns.diagnose({ name: unsigned })
      const records = yield* Dns.getRecords({ name: unsigned })

      assert.deepInclude(status, { imported: false, owner: null, dnsOwner: null, action: "set-txt-record" })
      assert.deepStrictEqual([diagnosis.verdict, diagnosis.problem], ["record-missing", null])
      assert.deepStrictEqual(records, { resolver: null, zonehash: null, records: [] })
    }))
})
