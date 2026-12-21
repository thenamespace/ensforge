import * as Effect from "effect/Effect"
import { bytesToHex, labelhash, namehash, zeroAddress, zeroHash } from "viem"
import { packetToBytes } from "viem/ens"

import * as Accounts from "../../Accounts.ts"
import { type ProofShape, zoneFacts } from "./builders/dnssec.ts"
import type * as Context from "./Context.ts"
import type { Fixture } from "./Fixture.ts"

const alice = Accounts.alice.address

// A gasless DNS name: nothing on chain, only the TXT records the gateway proves. Its check holds that it stays so.
const gaslessName = (fixture: {
  readonly id: string
  readonly cases: ReadonlyArray<string>
  readonly tags: { readonly [axis: string]: string }
  readonly name: string
  readonly v2?: true
  readonly records: (c: Context.Context, name: string) => Effect.Effect<ReadonlyArray<string>, Context.Error>
  readonly owner?: ReadonlyArray<string>
  readonly proof?: ProofShape
}): Fixture => {
  const seed = Effect.fnUntraced(function*(c: Context.Context) {
    const records = yield* fixture.records(c, fixture.name)

    return {
      name: fixture.name,
      ...zoneFacts({
        ...(records.length === 0 ? {} : { [fixture.name]: records }),
        ...(fixture.owner === undefined ? {} : { [`_ens.${fixture.name}`]: fixture.owner })
      }, fixture.proof)
    }
  })

  return {
    id: fixture.id,
    cases: fixture.cases,
    tags: { kind: "dns", state: "offchain", ...fixture.tags },
    ...(fixture.v2 === true ? { v2: true, launched: true, postlaunch: seed } : { prelaunch: seed }),
    check: Effect.fnUntraced(function*(c) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(fixture.name)])

      yield* c.expect("owner", owner, zeroAddress)
    })
  }
}

const extended = (c: Context.Context, context: string) => `ENS1 ${c.v1.extendedDnsResolver.address} ${context}`

// The proof shapes the oracle refuses, each signed for alice's `_ens` record and an `ENS1` record.
const refused = (id: string, cases: ReadonlyArray<string>, label: string, proof: ProofShape) =>
  gaslessName({
    id: `dns.proof.${id}`,
    cases,
    tags: { proof: id },
    name: `ensforge-${label}.com`,
    records: (c) => Effect.succeed([extended(c, `a[60]=${alice}`)]),
    owner: [`a=${alice}`],
    proof
  })

const publicSuffix = (id: string, cases: ReadonlyArray<string>, name: string, suffix: string, listed: boolean) => {
  const fixture = gaslessName({
    id: `dns.public-suffix.${id}`,
    cases,
    tags: { suffix: id },
    name,
    records: () => Effect.succeed([]),
    owner: [`a=${alice}`]
  })

  return {
    ...fixture,
    prelaunch: Effect.fnUntraced(function*(c) {
      if (listed) yield* c.call(c.v1.publicSuffixList, "addPublicSuffixes", [[bytesToHex(packetToBytes(suffix))]])

      return yield* fixture.prelaunch!(c, {})
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const isPublic = yield* c.read(c.v1.publicSuffixList, "isPublicSuffix", [bytesToHex(packetToBytes(suffix))])

      yield* c.expect("public suffix", isPublic, listed)
      yield* fixture.check(c, facts)
    })
  } satisfies Fixture
}

// A public suffix whose TLD node alice owns, as a TLD with its own ENS integration (`.box`) does: the DNS registrar
// cannot enable it (`PreconditionNotMet`), so no name under it imports.
const customTld: Fixture = (() => {
  const fixture = gaslessName({
    id: "dns.custom-tld",
    cases: ["D20"],
    tags: { suffix: "custom", cheat: "impersonation" },
    name: "ensforge.ensforgecustom",
    records: () => Effect.succeed([]),
    owner: [`a=${alice}`]
  })

  return {
    ...fixture,
    prelaunch: Effect.fnUntraced(function*(c) {
      const root = c.v1.root.address

      yield* c.call(c.v1.publicSuffixList, "addPublicSuffixes", [[bytesToHex(packetToBytes("ensforgecustom"))]])
      yield* c.cheat((client) => client.impersonateAccount({ address: root }))
      yield* c.cheat((client) => client.setBalance({ address: root, value: BigInt("10") ** BigInt("18") }))
      yield* c.call(c.v1.registry, "setSubnodeOwner", [zeroHash, labelhash("ensforgecustom"), alice], { account: root })
      yield* c.cheat((client) => client.stopImpersonatingAccount({ address: root }))

      return yield* fixture.prelaunch!(c, {})
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      yield* c.expect("TLD owner", yield* c.read(c.v1.registry, "owner", [namehash("ensforgecustom")]), alice)
      yield* fixture.check(c, facts)
    })
  }
})()

/**
 * Gasless DNS names whose zones the DNSSEC gateway serves: several `ENS1` records, invalid ones first or only, a
 * resolver that is not CCIP-Read aware, `DNSAliasResolver` rewrites, proofs the oracle refuses or that prove another
 * name or do not parse, and names under a public suffix of two labels and under a TLD that is none.
 */
export const dnsZones: ReadonlyArray<Fixture> = [
  gaslessName({
    id: "dns.offchain.several",
    cases: ["D05"],
    tags: { records: "several" },
    name: "ensforge-several.com",
    records: (c) =>
      Effect.succeed([
        "nonsense",
        "ENS1 nonexistent.eth",
        "ENS1 0x1234",
        extended(c, `a[60]=${Accounts.bob.address}`),
        extended(c, `a[60]=${Accounts.carol.address}`)
      ])
  }),
  gaslessName({
    id: "dns.offchain.invalid",
    cases: ["D05"],
    tags: { records: "invalid" },
    name: "ensforge-invalid.com",
    records: () => Effect.succeed(["nonsense", "ENS1 nonexistent.eth", "ENS1 0x1234"])
  }),
  gaslessName({
    id: "dns.offchain.non-ccip-aware",
    cases: ["X07"],
    tags: { records: "non-ccip-aware" },
    name: "ensforge-non-ccip.com",
    records: (c) => Effect.succeed([`ENS1 ${c.mocks.resolvers.nonCcipAware.address}`])
  }),
  // `DNSAliasResolver` resolves the name it rewrites to, here `records-v1.eth` (fixture `records.v1`): by suffix
  // (`com eth`), and by a whole name (`<name> records-v1.eth`).
  gaslessName({
    id: "dns.alias.suffix",
    cases: ["D10"],
    tags: { records: "alias" },
    name: "records-v1.com",
    v2: true,
    records: Effect.fnUntraced(function*(c) {
      return [`ENS1 ${(yield* c.v2).dnsAliasResolver.address} com eth`]
    })
  }),
  gaslessName({
    id: "dns.alias.name",
    cases: ["D10"],
    tags: { records: "alias" },
    name: "ensforge-alias.com",
    v2: true,
    records: Effect.fnUntraced(function*(c, name) {
      return [`ENS1 ${(yield* c.v2).dnsAliasResolver.address} ${name} records-v1.eth`]
    })
  }),
  refused("expired", ["D11", "D18"], "expired", { inceptionOffset: -30 * 86_400, expirationOffset: -60 }),
  refused("not-yet-valid", ["D11"], "future", { inceptionOffset: 3600 }),
  refused("unknown-algorithm", ["D11"], "algorithm", { algorithm: 99 }),
  refused("wildcard", ["D03"], "wildcard", { wildcard: true }),
  // A valid proof of another name's `_ens` record, served for this one.
  gaslessName({
    id: "dns.proof.other-name",
    cases: ["D12"],
    tags: { proof: "other-name" },
    name: "ensforge-reused.com",
    records: () => Effect.succeed([]),
    owner: [`a=${alice}`],
    proof: { provenName: "_ens.ensforge-other.com" }
  }),
  gaslessName({
    id: "dns.proof.malformed",
    cases: ["D02"],
    tags: { proof: "malformed" },
    name: "ensforge-malformed.com",
    records: (c) => Effect.succeed([extended(c, `a[60]=${alice}`)]),
    owner: [`a=${alice}`],
    proof: { malformed: true }
  }),
  // A lowercase `a=0x…` address: DNSRegistrar parses hex, so it names alice like a checksummed one.
  gaslessName({
    id: "dns.owner.lowercase",
    cases: ["D01"],
    tags: { owner: "lowercase" },
    name: "ensforge-lowercase.com",
    records: () => Effect.succeed([]),
    owner: [`a=${alice.toLowerCase()}`]
  }),
  publicSuffix("multi-label", ["H21"], "ensforge.co.nz", "co.nz", true),
  publicSuffix("unlisted", ["H22"], "ensforge.nottld", "nottld", false),
  customTld
]
