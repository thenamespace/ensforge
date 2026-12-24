import { assert, describe, it } from "@effect/vitest"
import type { Expectation } from "@ensforge/sdk/internal/migration/model"
import { differencesOf, type Observed } from "@ensforge/sdk/internal/migration/verify"

const alice = "0x00000000000000000000000000000000000000a1"
const bob = "0x00000000000000000000000000000000000000b0"
const resolver = "0x0000000000000000000000000000000000000e01"
const registry = "0x0000000000000000000000000000000000000f01"

const expected: Expectation = {
  name: "name.eth",
  owner: alice,
  resolver,
  subregistry: registry,
  records: { texts: { url: "https://ens.domains" }, addresses: { "60": alice }, contentHash: "ipfs://cid" },
  subnames: [{ name: "sub.name.eth", owner: alice }]
}

const observed: Observed = {
  kind: "v2-migrated",
  owner: alice,
  registry,
  resolver,
  subregistry: registry,
  subnames: [{ name: "sub.name.eth", protocol: "v2", owner: alice }],
  records: {
    texts: { url: "https://ens.domains" },
    // Addresses read back checksummed or not are the same record.
    addresses: { "60": alice.toUpperCase().replace("0X", "0x") },
    contentHash: { protocol: "ipfs", value: "cid", uri: "ipfs://cid" }
  }
}

describe("migration verification", () => {
  it("finds no difference in a migration that reached its expectation", () => {
    assert.deepStrictEqual(differencesOf(expected, observed), [])
  })

  it("finds no difference in empty records read back as none, or a CIDv0 read back as its CIDv1", () => {
    const uri = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"

    const differences = differencesOf(
      {
        ...expected,
        records: {
          texts: { avatar: "" },
          data: { proof: "0x" },
          contentHash: "ipfs://QmRAQB6YaCyidP37UdDnjFY5vQuiBrcqdyoW1CuDgwxkD4"
        }
      },
      {
        ...observed,
        records: {
          texts: { avatar: null },
          data: { proof: null },
          contentHash: { protocol: "ipfs", value: uri.slice("ipfs://".length), uri }
        }
      }
    )

    assert.deepStrictEqual(differences, [])
  })

  it("reports every differing field", () => {
    const differences = differencesOf(expected, {
      kind: "v1-wrapped",
      owner: bob,
      registry,
      resolver: null,
      subregistry: registry,
      subnames: [{ name: "sub.name.eth", protocol: "v1", owner: alice }],
      records: { texts: { url: null }, addresses: { "60": alice }, contentHash: null }
    })

    assert.deepStrictEqual(differences, [
      { name: "name.eth", field: "kind", expected: "v2-migrated", actual: "v1-wrapped" },
      { name: "name.eth", field: "owner", expected: alice, actual: bob },
      { name: "name.eth", field: "resolver", expected: resolver, actual: null },
      { name: "sub.name.eth", field: "owner", expected: alice, actual: null },
      { name: "name.eth", field: "text:url", expected: "https://ens.domains", actual: null },
      { name: "name.eth", field: "contentHash", expected: "ipfs://cid", actual: null }
    ])
  })

  it("leaves a resolver or subregistry the contracts chose unchecked", () => {
    const differences = differencesOf(
      { ...expected, resolver: null, subregistry: null, records: undefined },
      { ...observed, resolver: bob, subregistry: bob }
    )

    assert.deepStrictEqual(differences, [])
  })
})
