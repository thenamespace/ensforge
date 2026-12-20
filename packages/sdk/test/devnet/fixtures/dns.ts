import * as Effect from "effect/Effect"
import { type Address, bytesToHex, hexToBigInt, labelhash, namehash, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import { packetToBytes } from "viem/ens"

import { accounts } from "../accounts.ts"
import { txtProof, zoneFacts } from "./builders/dnssec.ts"
import { setV1Records } from "./builders/records.ts"
import { wrapName } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import type { Fixture } from "./Fixture.ts"
import { coins } from "./values.ts"

// Replays what DNSRegistrar.proveAndClaim does for `label.com` once its DNSSEC proof checks out: the registrar,
// owner of `com`, sets the record. Proof verification itself is tested with real proofs (D11, D12). Without a
// resolver, the name has no records on chain.
const imported = Effect.fnUntraced(function*(
  c: Context.Context,
  label: string,
  owner: PrivateKeyAccount,
  options: { readonly resolver: boolean } = { resolver: true }
) {
  const registrar = c.v1.dnsRegistrar.address
  const resolver = options.resolver ? c.v1.publicResolver.address : zeroAddress
  const name = `${label}.com`

  yield* c.cheat((client) => client.impersonateAccount({ address: registrar }))
  yield* c.cheat((client) => client.setBalance({ address: registrar, value: 10n ** 18n }))
  yield* c.call(c.v1.registry, "setSubnodeRecord", [namehash("com"), labelhash(label), owner.address, resolver, 0n], {
    account: registrar
  })
  yield* c.cheat((client) => client.stopImpersonatingAccount({ address: registrar }))

  if (options.resolver) {
    yield* setV1Records(c, {
      resolver,
      node: namehash(name),
      from: owner,
      records: { addresses: [[coins.eth, owner.address]] }
    })
  }

  return { name, owner: owner.address, resolver }
})

// A gasless record for `name` naming the ExtendedDNSResolver, whose ETH address is `address`.
const gasless = (c: Context.Context, address: Address) => `ENS1 ${c.v1.extendedDnsResolver.address} a[60]=${address}`

/**
 * DNS names: imported on ENSv1 (also wrapped, without a resolver, with a subname, or by a real proof the gateway
 * later serves a stale one of), one resolved off-chain from its `ENS1` TXT record (the gateways serve the zones in
 * their `zoneFacts`), and a TLD synced into ENSv2.
 *
 * @internal
 */
export const dns: ReadonlyArray<Fixture> = [
  {
    id: "dns.imported",
    cases: ["M:C4", "D07"],
    tags: { kind: "dns", state: "imported", cheat: "impersonation" },
    // Its zone also publishes a gasless record, which the imported resolver takes precedence over.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* imported(c, "imported", accounts.alice)

      return { ...name, ...zoneFacts({ [name.name]: [gasless(c, accounts.bob.address)] }) }
    }),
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
        ...zoneFacts({
          "ensforge-offchain.com": [`${gasless(c, accounts.alice.address)} t[url]=https://ensforge.com/dns`]
        })
      }),
    // Not imported: nothing on chain names it.
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("owner", owner, zeroAddress)
    })
  },
  {
    id: "dns.imported.no-resolver",
    cases: ["D07"],
    tags: { kind: "dns", state: "imported", resolver: "none", cheat: "impersonation" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* imported(c, "imported-bare", accounts.alice, { resolver: false })

      return { ...name, ...zoneFacts({ [name.name]: [gasless(c, accounts.bob.address)] }) }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      yield* c.expect("owner", yield* c.read(c.v1.registry, "owner", [node]), accounts.alice.address)
      yield* c.expect("resolver", yield* c.read(c.v1.registry, "resolver", [node]), zeroAddress)
    })
  },
  {
    id: "dns.imported.subname",
    cases: ["D08"],
    tags: { kind: "dns", state: "imported-subname", cheat: "impersonation" },
    // A subname its owner created in the ENSv1 registry, with records on the PublicResolver.
    prelaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* imported(c, "imported-parent", accounts.alice)
      const resolver = c.v1.publicResolver.address
      const name = `sub.${parent.name}`

      yield* c.call(c.v1.registry, "setSubnodeRecord", [
        namehash(parent.name),
        labelhash("sub"),
        accounts.alice.address,
        resolver,
        0n
      ], { account: accounts.alice })
      yield* setV1Records(c, {
        resolver,
        node: namehash(name),
        from: accounts.alice,
        records: { addresses: [[coins.eth, accounts.alice.address]] }
      })

      return { name, parent: parent.name, owner: accounts.alice.address, resolver }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const resolver = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

      yield* c.expect("resolver", resolver, c.v1.publicResolver.address)
    })
  },
  {
    id: "dns.proof.stale",
    cases: ["D11"],
    tags: { kind: "dns", state: "imported", proof: "stale" },
    // Imported by DNSRegistrar.proveAndClaim with a proof signed a minute ago, for alice. The gateway then serves an
    // older proof, still within its validity, that names bob.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = "ensforge-stale.com"
      const owner = `_ens.${name}`
      const inception = Number(yield* c.clock.now) - 60
      const proof = txtProof(owner, [`a=${accounts.alice.address}`], inception)

      yield* c.call(c.v1.dnsRegistrar, "proveAndClaim", [bytesToHex(packetToBytes(name)), proof])

      return {
        name,
        owner: accounts.alice.address,
        importedInception: inception,
        ...zoneFacts({ [owner]: [`a=${accounts.bob.address}`] }, {
          inception: inception - 86_400,
          expirationOffset: 365 * 86_400
        })
      }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      yield* c.expect("owner", yield* c.read(c.v1.registry, "owner", [node]), accounts.alice.address)
      yield* c.expect("inception", yield* c.read(c.v1.dnsRegistrar, "inceptions", [node]), facts["importedInception"])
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
