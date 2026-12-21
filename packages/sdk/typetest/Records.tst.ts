import type { ContentHash, Ensforge, EnsforgeError } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk"
import { type Ensforge as EffectEnsforge, Records as EffectRecords } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

declare const ens: Ensforge.Ensforge

const Settings = Schema.Struct({ theme: Schema.Literals(["light", "dark"]) })
const Profile = Records.schema({
  texts: { url: Schema.String, "com.example.settings": Schema.fromJsonString(Settings) },
  addresses: { eth: true, btc: true },
  contentHash: true
})

describe("Records.textKeys", () => {
  it("types the standard keys and still takes any key", () => {
    expect<Records.TextKey>().type.toBeAssignableFrom<"com.github">()
    expect<Records.TextKey>().type.not.toBeAssignableFrom<"com.example">()
    expect(Records.get).type.toBeCallableWith(ens, { name: "nick.eth", texts: ["avatar", "com.example"] })
    expect(Records.set).type.toBeCallableWith({ name: "nick.eth", texts: { avatar: null, "com.example": "x" } })
  })
})

describe("Records.getTyped", () => {
  it("types each declared record by its codec", async () => {
    expect(await Records.getTyped(ens, { name: "nick.eth", schema: Profile })).type.toBe<
      & { readonly resolver: Address | null }
      & {
        readonly texts: {
          readonly url: string | null
          readonly "com.example.settings": { readonly theme: "light" | "dark" } | null
        }
      }
      & { readonly addresses: { readonly eth: Address | null; readonly btc: string | null } }
      & { readonly contentHash: ContentHash.Decoded | null }
    >()
  })

  it("mirrors the Promise read in the Effect API", () => {
    expect(EffectRecords.getTyped({ name: "nick.eth", schema: Profile })).type.toBe<
      Effect.Effect<Records.Typed<typeof Profile>, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>
    >()
  })

  it("refuses codecs that do not encode to a string", () => {
    expect(Records.schema).type.not.toBeCallableWith({ texts: { level: Schema.Number } })
  })
})

describe("Records.setTyped", () => {
  it("takes the declared records with their types, or null", () => {
    expect(Records.setTyped).type.toBeCallableWith({
      name: "nick.eth",
      schema: Profile,
      records: { texts: { "com.example.settings": { theme: "dark" }, url: null }, addresses: { btc: null } }
    })
    expect(Records.setTyped).type.not.toBeCallableWith({
      name: "nick.eth",
      schema: Profile,
      records: { texts: { "com.example.settings": { theme: "blue" } } }
    })
    expect(Records.setTyped).type.not.toBeCallableWith({
      name: "nick.eth",
      schema: Profile,
      records: { texts: { avatar: "https://x.example" } }
    })
  })
})
