import * as Effect from "effect/Effect"
import { hexToBigInt, labelhash, namehash, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { accounts } from "../accounts.ts"
import { setV1Records } from "./builders/records.ts"
import { wrapName } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import type { Fixture } from "./Fixture.ts"
import { coins } from "./values.ts"

// Replays what DNSRegistrar.proveAndClaim does for `label.com` once its DNSSEC proof checks out: the registrar,
// owner of `com`, sets the record. Proof verification itself is tested with real proofs (D11, D12).
const imported = Effect.fnUntraced(function*(c: Context.Context, label: string, owner: PrivateKeyAccount) {
  const registrar = c.v1.dnsRegistrar.address
  const resolver = c.v1.publicResolver.address
  const name = `${label}.com`

  yield* c.cheat((client) => client.impersonateAccount({ address: registrar }))
  yield* c.cheat((client) => client.setBalance({ address: registrar, value: 10n ** 18n }))
  yield* c.call(c.v1.registry, "setSubnodeRecord", [namehash("com"), labelhash(label), owner.address, resolver, 0n], {
    account: registrar
  })
  yield* c.cheat((client) => client.stopImpersonatingAccount({ address: registrar }))

  yield* setV1Records(c, {
    resolver,
    node: namehash(name),
    from: owner,
    records: { addresses: [[coins.eth, owner.address]] }
  })

  return { name, owner: owner.address, resolver }
})

/**
 * DNS names: imported on ENSv1 (also wrapped), one resolved off-chain from its `ENS1` TXT record (the gateways serve
 * its proof from the `dnsTxt` fact), and a TLD synced into ENSv2.
 *
 * @internal
 */
export const dns: ReadonlyArray<Fixture> = [
  {
    id: "dns.imported",
    cases: ["M:C4", "D07", "D08"],
    tags: { kind: "dns", state: "imported", cheat: "impersonation" },
    prelaunch: (c) => imported(c, "imported", accounts.alice),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("owner", owner, accounts.alice.address)
    })
  },
  {
    id: "dns.offchain",
    cases: ["M:C5", "D04"],
    tags: { kind: "dns", state: "offchain" },
    prelaunch: (c) =>
      Effect.succeed({
        name: "ensforge-offchain.com",
        resolver: c.v1.extendedDnsResolver.address,
        dnsTxt:
          `ENS1 ${c.v1.extendedDnsResolver.address} a[60]=${accounts.alice.address} t[url]=https://ensforge.com/dns`
      }),
    // Not imported: nothing on chain names it.
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("owner", owner, zeroAddress)
    })
  },
  {
    id: "dns.imported.wrapped",
    cases: ["D15", "T13"],
    tags: { kind: "dns", state: "imported", wrapped: "true", cheat: "impersonation" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* imported(c, "wrapped-dns", accounts.bob)

      yield* wrapName(c, { name: name.name, owner: accounts.bob })

      return name
    }),
    // A name outside `.eth` wrapped without a parent setting it has wrapper expiry 0.
    check: Effect.fnUntraced(function*(c, facts) {
      const [owner, , expiry] = yield* c.read(c.v1.nameWrapper, "getData", [
        hexToBigInt(namehash(String(facts["name"])))
      ])

      yield* c.expect("wrapper owner", owner, accounts.bob.address)
      yield* c.expect("wrapper expiry", expiry, 0n)
    })
  },
  {
    id: "dns.synced-tld",
    cases: ["D17", "T14", "M:C2"],
    tags: { kind: "dns", state: "synced-tld" },
    v2: true,
    launched: true,
    // The TemporaryDNSRegistrar turns a reserved public-suffix TLD into a registered one, owned by its token owner.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      yield* c.call(v2.temporaryDnsRegistrar, "syncTLD", ["org"])

      return { name: "org", owner: accounts.nameOwner.address }
    }),
    check: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const status = yield* c.read(v2.rootRegistry, "getStatus", [hexToBigInt(labelhash("org"))])
      const owner = yield* c.read(v2.rootRegistry, "findOwner", ["org"])

      yield* c.expect("status", status, 2)
      yield* c.expect("owner", owner, accounts.nameOwner.address)
    })
  }
]
