import { assert, describe, it } from "@effect/vitest"
import { Ensforge, Records, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
// No request reaches the transport: every case fails while the options are checked, before the first read.
const layer = Ensforge.layer({ chain: mainnet, account: signer })

// The values `Records.set` refuses before its first read, which `Records.validate` refuses too.
const valueRefusals = [
  ["a coin it does not know", { addresses: { notacoin: "x" } }, "InvalidCoinType"],
  ["an ETH address that is not one", { addresses: { eth: "0x1234" } }, "InvalidAddress"],
  ["a BTC address that is not one", { addresses: { btc: "bc1-not-an-address" } }, "InvalidAddress"],
  ["a content hash it cannot encode", { contentHash: "https://nick.eth" }, "InvalidContentHash"],
  ["an ABI as a URI record", { abi: { contentType: 8n, value: [] } }, "InvalidRecordValue"],
  ["a URI as a JSON ABI record", { abi: { value: "https://abi.example" } }, "InvalidRecordValue"],
  ["an ABI content type ENSIP-4 does not define", { abi: { contentType: 3n, value: "0x" } }, "InvalidRecordValue"],
  ["an interface ID that is not 4 bytes", { interfaces: { "0x01ff": null } }, "InvalidRecordValue"],
  ["data that is not hex", { data: { key: "plain" as `0x${string}` } }, "InvalidRecordValue"],
  ["data that is not whole bytes", { data: { key: "0x123" } }, "InvalidRecordValue"],
  ["one coin with two values", { addresses: { eth: `0x${"11".repeat(20)}`, "60": null } }, "InvalidRecordValue"],
  ["a coin named after a property of every object", { addresses: { constructor: null } }, "InvalidCoinType"]
] as const

describe("Records.set", () => {
  it.effect.each(
    [
      ["nothing to write", { name: "nick.eth" }, "InvalidRecordValue"],
      ["empty record maps", { name: "nick.eth", texts: {}, addresses: {} }, "InvalidRecordValue"],
      ["a name that does not normalize", { name: "nick..eth", texts: { url: "x" } }, "InvalidName"],
      ["a resolver that is not an address", { name: "nick.eth", resolver: "0x12" as `0x${string}` }, "InvalidAddress"],
      ...valueRefusals.map(([title, changes, reason]) => [title, { name: "nick.eth", ...changes }, reason] as const)
    ] as const
  )("refuses %s before reading the chain", ([, options, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.prepare(Records.set(options)))

      assert.strictEqual(error._tag, "InputError")
      assert.strictEqual(error.reason._tag, reason)
    }).pipe(Effect.provide(layer)))
})

describe("Records.validate", () => {
  it.effect.each(valueRefusals)("refuses %s as Records.set does", ([, changes, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Records.validate(changes))

      assert.strictEqual(error.reason._tag, reason)
    }), { meta: { cases: ["K47"] } })
})
