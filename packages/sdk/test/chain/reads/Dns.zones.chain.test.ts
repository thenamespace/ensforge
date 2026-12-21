import { assert } from "@effect/vitest"
import { Dns, Records } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

// The DNSSEC gateway proves the zones the DNS fixtures publish, and the devnet's oracle verifies them: its trust
// anchor takes signatures of DummyAlgorithm, so a proof fails only where its shape is wrong.
DevnetTest.layer(Mainnet)("DNS names whose zones the devnet's DNSSEC gateway proves", (it) => {
  it.effect(
    "takes the first ENS1 record that names a usable resolver, past invalid ones",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const several = yield* l1.fixtures.byId("dns.offchain.several")
        const invalid = yield* l1.fixtures.byId("dns.offchain.invalid")

        const [found, records, none, unresolved, strict] = yield* Effect.all([
          Dns.getOffchainResolver({ name: several.name }),
          Records.get({ name: several.name, addresses: ["eth"] }),
          Dns.getOffchainResolver({ name: invalid.name }),
          Records.get({ name: invalid.name, addresses: ["eth"] }),
          Effect.flip(Records.get({ name: invalid.name, addresses: ["eth"], strict: true }))
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(found, {
          resolver: l1.ensV1.extendedDnsResolver.address,
          context: `a[60]=${accounts.bob.address}`
        })
        assert.deepStrictEqual(records.addresses, { eth: accounts.bob.address })
        assert.isNull(none)
        assert.deepStrictEqual(unresolved.addresses, { eth: null })
        assert.deepStrictEqual([strict._tag, strict.reason._tag], ["ResolverError", "ResolverNotFound"])
      }),
    { meta: { cases: ["D05"] } }
  )

  it.effect(
    "reads an imported name from its resolver over its gasless record, and from the gasless record without one",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const imported = yield* l1.fixtures.byId("dns.imported")
        const bare = yield* l1.fixtures.byId("dns.imported.no-resolver")

        const [onChain, gasless] = yield* Effect.all([
          Records.get({ name: imported.name, addresses: ["eth"] }),
          Records.get({ name: bare.name, addresses: ["eth"] })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(onChain.addresses, { eth: accounts.alice.address })
        assert.deepStrictEqual(gasless.addresses, { eth: accounts.bob.address })
      }),
    { meta: { cases: ["D07"] } }
  )

  it.effect(
    "reads a subname an imported name created in ENSv1",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.imported.subname")

        const records = yield* Records.get({ name: fixture.name, addresses: ["eth"] }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(records.addresses, { eth: accounts.alice.address })
      }),
    { meta: { cases: ["D08"] } }
  )

  it.effect(
    "reads the name DNSAliasResolver rewrites a DNS name to, by suffix and by whole name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const target = yield* l1.fixtures.byId("records.v1")
        const bySuffix = yield* l1.fixtures.byId("dns.alias.suffix")
        const byName = yield* l1.fixtures.byId("dns.alias.name")
        const read = (name: string) => Records.get({ name, texts: ["url", "com.github"], addresses: ["eth"] })

        const [expected, suffix, name] = yield* Effect.all([
          read(target.name),
          read(bySuffix.name),
          read(byName.name)
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(expected.addresses, { eth: accounts.alice.address })
        assert.deepStrictEqual([suffix.texts, suffix.addresses], [expected.texts, expected.addresses])
        assert.deepStrictEqual([name.texts, name.addresses], [expected.texts, expected.addresses])
      }),
    { meta: { cases: ["D10"] } }
  )

  it.effect(
    "reports a proof the oracle refuses as proof-invalid: expired, not yet valid, unknown algorithm, wildcard",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = ["expired", "not-yet-valid", "unknown-algorithm", "wildcard"]
        const fixtures = yield* Effect.forEach(ids, (id) => l1.fixtures.byId(`dns.proof.${id}`))

        const statuses = yield* Effect.forEach(fixtures, (fixture) => Dns.getStatus({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(
          statuses.map(({ dnsOwner, proofValid, action }) => ({ dnsOwner, proofValid, action })),
          ids.map(() => ({ dnsOwner: accounts.alice.address, proofValid: false, action: "proof-invalid" as const }))
        )
      }),
    { meta: { cases: ["D11", "D03"] } }
  )

  it.effect(
    "fails a gasless name's resolution with DnsError when its proof does not verify",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.proof.expired")

        const error = yield* Effect.flip(Records.get({ name: fixture.name, addresses: ["eth"] })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual([error._tag, error.reason._tag], ["DnsError", "DnssecProofFailed"])
      }),
    { meta: { cases: ["D18"] } }
  )

  it.effect(
    "reports a proof older than the one imported as proof-invalid, though the oracle verifies it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.proof.stale")

        const status = yield* Dns.getStatus({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [status.owner, status.dnsOwner, status.proofValid, status.importedInception, status.action],
          [accounts.alice.address, accounts.bob.address, true, fixture.facts["importedInception"], "proof-invalid"]
        )
        assert.isBelow(status.proofInception, status.importedInception!)
      }),
    { meta: { cases: ["D11"] } }
  )

  it.effect(
    "takes no owner from a valid proof of another name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.proof.other-name")

        const status = yield* Dns.getStatus({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([status.dnsOwner, status.action], [null, "set-txt-record"])
      }),
    { meta: { cases: ["D12"] } }
  )

  it.effect(
    "reads a name without TXT records as missing, and fails with GatewayResponseInvalid on records that do not parse",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const malformed = yield* l1.fixtures.byId("dns.proof.malformed")
        // No fixture publishes this name: the gateway answers an empty proof, as for NXDOMAIN.
        const missing = "ensforge-missing.com"

        const [status, proof, resolver, errors] = yield* Effect.all([
          Dns.getStatus({ name: missing }),
          Dns.getProof({ name: missing }),
          Dns.getOffchainResolver({ name: missing }),
          Effect.all([
            Effect.flip(Dns.getStatus({ name: malformed.name })),
            Effect.flip(Dns.getOffchainResolver({ name: malformed.name }))
          ])
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [status.dnsOwner, status.proofValid, status.proofInception, status.action],
          [null, false, 0, "set-txt-record"]
        )
        assert.deepStrictEqual([proof.txt, proof.inception], [[], 0])
        assert.isNull(resolver)
        assert.deepStrictEqual(
          errors.map((error) => [error._tag, error.reason._tag]),
          [["GatewayError", "GatewayResponseInvalid"], ["GatewayError", "GatewayResponseInvalid"]]
        )
      }),
    { meta: { cases: ["D02"] } }
  )

  it.effect(
    "reads a lowercase a=0x… owner as its checksummed address, as DNSRegistrar does",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.owner.lowercase")

        const status = yield* Dns.getStatus({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([status.dnsOwner, status.proofValid, status.action], [
          accounts.alice.address,
          true,
          "claim"
        ])
      }),
    { meta: { cases: ["D01"] } }
  )

  it.effect(
    "lets a name under a listed public suffix of two labels be claimed, and reports one under no suffix, or under a TLD "
      + "with its own integration, unsupported",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const listed = yield* l1.fixtures.byId("dns.public-suffix.multi-label")
        const unlisted = yield* l1.fixtures.byId("dns.public-suffix.unlisted")
        const custom = yield* l1.fixtures.byId("dns.custom-tld")

        const statuses = yield* Effect.forEach([listed, unlisted, custom], ({ name }) => Dns.getStatus({ name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(statuses.map(({ dnsOwner, proofValid, action }) => [dnsOwner, proofValid, action]), [
          [accounts.alice.address, true, "claim"],
          [accounts.alice.address, true, "unsupported"],
          [accounts.alice.address, true, "unsupported"]
        ])
      }),
    { meta: { cases: ["H21", "H22", "D20"] } }
  )

  it.effect(
    "fails with OffchainLookupInvalid when an ENS1 resolver answers with an OffchainLookup it cannot follow",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.offchain.non-ccip-aware")

        const error = yield* Effect.flip(Records.get({ name: fixture.name, addresses: ["eth"] })).pipe(
          Effect.provide(layer)
        )

        // The DNS TLD resolver passes the resolver's lookup on, with the OffchainDNSResolver as its sender: a lookup no
        // client may follow.
        assert.deepStrictEqual([error._tag, error.reason._tag], ["GatewayError", "OffchainLookupInvalid"])
      }),
    { meta: { cases: ["X07"] } }
  )

  it.effect(
    "diagnoses a refused proof at the set the oracle refuses, with the oracle's error",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = ["expired", "not-yet-valid", "unknown-algorithm", "wildcard"]
        const fixtures = yield* Effect.forEach(ids, (id) => l1.fixtures.byId(`dns.proof.${id}`))

        const reports = yield* Effect.forEach(fixtures, (fixture) => Dns.diagnose({ name: fixture.name })).pipe(
          Effect.provide(layer)
        )

        assert.deepStrictEqual(
          reports.map(({ verdict, problem }) => [verdict, problem?.zone, problem?.type, problem?.error]),
          [
            ["proof-invalid", ".", "DNSKEY", "SignatureExpired"],
            ["proof-invalid", ".", "DNSKEY", "SignatureNotValidYet"],
            ["proof-invalid", "_ens.ensforge-algorithm.com", "TXT", "NoMatchingProof"],
            ["proof-invalid", "_ens.ensforge-wildcard.com", "TXT", "InvalidLabelCount"]
          ]
        )
        assert.strictEqual(reports[2]?.record.signature?.algorithmSupported, false)
      }),
    { meta: { cases: ["D11", "D03"] } }
  )

  it.effect(
    "diagnoses a verified proof that names an owner as valid, and a name without an _ens record as record-missing",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("dns.owner.lowercase")

        const [valid, missing] = yield* Effect.all([
          Dns.diagnose({ name: fixture.name }),
          Dns.diagnose({ name: "ensforge-missing.com" })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(
          [
            valid.verdict,
            valid.record.dnsOwner,
            valid.record.verified,
            valid.zones.map(({ zone, verified }) => [zone, verified])
          ],
          ["valid", accounts.alice.address, true, [[".", true]]]
        )
        assert.deepStrictEqual([missing.verdict, missing.record.txt, missing.problem], ["record-missing", [], null])
      }),
    { meta: { cases: ["D01", "D02"] } }
  )
})
