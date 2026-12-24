import { assert, describe, it } from "@effect/vitest"
import { Read } from "@ensforge/react"
import { Ensforge, IndexerBigname } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk/effect"
import { mainnet } from "viem/chains"

const text = Read.make({ key: "Records.getText", run: Records.getText })
const client = (options?: Partial<Ensforge.Ensforge.Options>) => Ensforge.make({ chain: mainnet, ...options })
const optionsKey = (options: unknown) => Read.keyOf(text, client(), options)

describe("Read.keyOf", () => {
  it.each([
    ["field order", { name: "nick.eth", key: "url" }, { key: "url", name: "nick.eth" }],
    ["undefined fields", { name: "nick.eth", blockTag: undefined }, { name: "nick.eth" }],
    ["name case", { name: "Nick.ETH" }, { name: "nick.eth" }],
    ["names case", { names: ["Alice.eth", "bob.eth"] }, { names: ["alice.eth", "bob.eth"] }],
    ["parent case", { parent: "ENS.eth" }, { parent: "ens.eth" }],
    [
      "address case",
      { address: "0x00000000000000000000000000000000000A11CE" },
      { address: "0x00000000000000000000000000000000000a11ce" }
    ],
    ["signal and callbacks", { name: "a.eth", signal: new AbortController().signal, onStep: () => 1 }, {
      name: "a.eth"
    }]
  ])("ignores %s", (_, left, right) => {
    assert.strictEqual(optionsKey(left), optionsKey(right))
  })

  it.each([
    [{ duration: 1n }, { duration: 1 }],
    [{ name: "a.eth" }, { name: "b.eth" }],
    [{ names: ["a.eth", "b.eth"] }, { names: ["b.eth", "a.eth"] }],
    // A text record's key keeps its case, even one that is an address.
    [{ key: "0x00000000000000000000000000000000000A11CE" }, { key: "0x00000000000000000000000000000000000a11ce" }],
    // Regression: nested fields named `name` were normalized, so plans for other records shared one.
    [{ name: "a.eth", texts: { name: "Alice" } }, { name: "a.eth", texts: { name: "alice" } }]
  ])("tells options apart (%#)", (left, right) => {
    assert.notStrictEqual(optionsKey(left), optionsKey(right))
  })

  it("keeps invalid names as typed, so the read fails on them", () => {
    assert.strictEqual(optionsKey({ name: "a..eth" }), "ensforge:1:::Records.getText:{\"name\":\"a..eth\"}")
  })

  it("names the chain, the read and the options", () => {
    assert.strictEqual(
      Read.keyOf(text, client(), { name: "Nick.eth", key: "url", blockNumber: 5n }),
      "ensforge:1:::Records.getText:{\"blockNumber\":\"5n\",\"key\":\"url\",\"name\":\"nick.eth\"}"
    )
  })

  // Regression: reads were keyed by chain only, so a client of another account reused the first account's answers.
  it("names the client's account and indexer, whatever the client object", () => {
    const account = "0xAbCdEf0123456789aBCdEf0123456789AbcDEF01"
    const indexer = IndexerBigname.make({ url: "https://bigname.internal" })
    const options = { name: "nick.eth", key: "url" }

    assert.strictEqual(
      Read.keyOf(text, client({ account, indexer }), options),
      `ensforge:1:0xabcdef0123456789abcdef0123456789abcdef01:${indexer.key}:Records.getText:{"key":"url","name":"nick.eth"}`
    )
    assert.notStrictEqual(Read.keyOf(text, client({ account }), options), Read.keyOf(text, client(), options))
    assert.strictEqual(Read.keyOf(text, client({ account }), options), Read.keyOf(text, client({ account }), options))
  })
})
