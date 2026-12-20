import { assert } from "@effect/vitest"
import { Dns, Records, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "./writes.test-utils.ts"

// The names' `_ens` records name alice, and the devnet's DNSSEC gateway proves them.
DevnetTest.layer(Mainnet, { isolate: true })("Dns.claim on the Mainnet devnet", (it) => {
  it.effect("imports a name for its DNS owner with the PublicResolver and the address passed", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(accounts.alice)
      const { name } = yield* l1.fixtures.byId("dns.owner.lowercase")

      const { status, records } = yield* Effect.gen(function*() {
        yield* Write.send(Dns.claim({ name, address: accounts.alice.address }))

        return {
          status: yield* Dns.getStatus({ name }),
          records: yield* Records.get({ name, addresses: ["eth"] })
        }
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual([status.owner, status.action], [accounts.alice.address, "none"])
      assert.deepStrictEqual(records.addresses, { eth: accounts.alice.address })
    }))

  it.effect(
    "imports a name for its DNS owner when another account sends the claim, which may not choose its resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.bob)
        const { name } = yield* l1.fixtures.byId("dns.public-suffix.multi-label")

        const { refused, status } = yield* Effect.gen(function*() {
          const refused = yield* Effect.flip(
            Write.prepare(Dns.claim({ name, resolver: accounts.bob.address }))
          )
          yield* Write.send(Dns.claim({ name }))

          return { refused, status: yield* Dns.getStatus({ name }) }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "NotApproved"])
        assert.deepStrictEqual([status.owner, status.action], [accounts.alice.address, "none"])
      }),
    { meta: { cases: ["D21"] } }
  )

  it.effect("refuses a name the DNS registrar cannot import before anything is sent", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(accounts.alice)
      const ids = ["dns.custom-tld", "dns.public-suffix.unlisted", "dns.proof.stale", "dns.proof.expired"]
      const fixtures = yield* Effect.forEach(ids, (id) => l1.fixtures.byId(id))

      const errors = yield* Effect.forEach(fixtures, ({ name }) => Effect.flip(Write.prepare(Dns.claim({ name }))))
        .pipe(
          Effect.provide(layer)
        )

      assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag]), [
        ["DnsError", "TldNotManaged"],
        ["DnsError", "TldNotPublic"],
        ["DnsError", "ProofStale"],
        ["DnsError", "DnssecProofFailed"]
      ])
    }), { meta: { cases: ["D20", "D11"] } })
})
