import { assert, describe, it } from "@effect/vitest"
import { Ensforge, Records, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const Settings = Schema.Struct({ theme: Schema.Literals(["light", "dark"]) })
const Profile = Records.schema({
  texts: { url: Schema.String, "com.example.settings": Schema.fromJsonString(Settings) },
  addresses: { eth: true, "2147492101": true },
  data: { "com.example.blob": Schema.TemplateLiteral(["0x", Schema.String]) }
})

describe("Records.schema", () => {
  it("selects its records, reading decimal coins by coin type", () => {
    assert.deepStrictEqual(Profile.selection, {
      texts: ["url", "com.example.settings"],
      addresses: [BigInt(2_147_492_101), "eth"],
      data: ["com.example.blob"]
    })
  })
})

describe("Records.decodeTyped", () => {
  it("decodes set records and keeps unset ones null", { meta: { cases: ["K46"] } }, () => {
    const decoded = Records.decodeTyped(Profile, {
      resolver: null,
      texts: { url: null, "com.example.settings": "{\"theme\":\"dark\"}" },
      addresses: { eth: null, "2147492101": "0x225f137127d9067788314bc7fcc1f36746a3c3B5" },
      data: { "com.example.blob": "0x01" }
    })

    assert.deepStrictEqual(Result.getOrThrow(decoded), {
      resolver: null,
      texts: { url: null, "com.example.settings": { theme: "dark" } },
      addresses: { eth: null, "2147492101": "0x225f137127d9067788314bc7fcc1f36746a3c3B5" },
      data: { "com.example.blob": "0x01" }
    })
  })

  it("fails with RecordInvalid for a stored value its codec does not decode", { meta: { cases: ["K46"] } }, () => {
    const decoded = Records.decodeTyped(Profile, {
      resolver: null,
      texts: { url: null, "com.example.settings": "{\"theme\":\"blue\"}" }
    })

    assert.isTrue(Result.isFailure(decoded))
    if (Result.isFailure(decoded)) {
      assert.strictEqual(decoded.failure.reason._tag, "RecordInvalid")
      assert.strictEqual(decoded.failure.code, "RECORD_INVALID")
    }
  })
})

describe("Records.encodeTyped", () => {
  it("encodes values, keeps deletions, and leaves out records not given", { meta: { cases: ["K46"] } }, () => {
    const changes = Records.encodeTyped(Profile, {
      texts: { "com.example.settings": { theme: "light" }, url: null },
      addresses: { eth: "0x225f137127d9067788314bc7fcc1f36746a3c3B5" }
    })

    assert.deepStrictEqual(Result.getOrThrow(changes), {
      texts: { "com.example.settings": "{\"theme\":\"light\"}", url: null },
      addresses: { eth: "0x225f137127d9067788314bc7fcc1f36746a3c3B5" }
    })
  })

  it.each(
    [
      ["a value its codec does not encode", { texts: { "com.example.settings": { theme: "blue" } } }],
      ["a text record the schema does not declare", { texts: { avatar: "https://x.example" } }],
      ["a coin the schema does not declare", { addresses: { btc: null } }],
      ["a content hash the schema does not declare", { contentHash: null }]
    ] as const
  )("refuses %s with InvalidRecordValue", (_, changes) => {
    // The values are wrong on purpose, past what the types allow.
    const encoded = Records.encodeTyped(Profile, changes as Records.TypedChanges<typeof Profile>)

    assert.strictEqual(Result.isFailure(encoded) ? encoded.failure.reason._tag : undefined, "InvalidRecordValue")
  })
})

describe("Records.setTyped", () => {
  it.effect("fails a value its codec does not encode when prepared, before reading the chain", () =>
    Effect.gen(function*() {
      const write = Records.setTyped({
        name: "nick.eth",
        schema: Profile,
        records: { texts: { "com.example.settings": { theme: "blue" as "dark" } } }
      })

      const error = yield* Effect.flip(Write.prepare(write))

      assert.strictEqual(write.operation, "Records.set")
      assert.strictEqual(error.reason._tag, "InvalidRecordValue")
    }).pipe(
      Effect.provide(Ensforge.layer({
        chain: mainnet,
        account: privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
      }))
    ))
})
