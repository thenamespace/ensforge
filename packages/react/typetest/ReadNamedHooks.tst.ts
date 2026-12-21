import { useAddress, useName, usePreview, useRecords, useSubnames, useText, useTypedRecords } from "@ensforge/react"
import type { EnsforgeError, IndexerModel, Name, Plan } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk"
import * as Schema from "effect/Schema"
import { describe, expect, it } from "tstyche"
import type { Address } from "viem"

describe("named read hooks", () => {
  it("return their read's value and typed error", () => {
    expect(useText({ name: "nick.eth", key: "url" }).data).type.toBe<string | null | undefined>()
    expect(useText({ name: "nick.eth", key: "url" }).error).type.toBe<EnsforgeError.EnsforgeError | undefined>()
    expect(useName({ name: "nick.eth" }).data).type.toBe<Name.State | undefined>()
    expect(usePreview(undefined as { readonly plan: Plan.Plan } | undefined).data).type.toBe<Plan.Preview | undefined>()
  })

  it("narrow an address to its coin", () => {
    expect(useAddress({ name: "nick.eth" }).data).type.toBe<Address | null | undefined>()
    expect(useAddress({ name: "nick.eth", coin: "btc" }).data).type.toBe<string | null | undefined>()
  })

  it("narrow records to the selection", () => {
    const { data } = useRecords({ name: "nick.eth", texts: ["url"], addresses: ["eth"] })

    expect(data?.texts.url).type.toBe<string | null | undefined>()
    expect(data?.addresses.eth).type.toBe<Address | null | undefined>()
    expect<NonNullable<typeof data>>().type.not.toHaveProperty("contentHash")
  })

  it("type a schema's records by their codecs", () => {
    const Profile = Records.schema({
      texts: { "com.example.level": Schema.FiniteFromString },
      addresses: { eth: true }
    })
    const { data } = useTypedRecords({ name: "nick.eth", schema: Profile })

    expect(data?.texts["com.example.level"]).type.toBe<number | null | undefined>()
    expect(data?.addresses.eth).type.toBe<Address | null | undefined>()
  })

  it("list the items of a paged read", () => {
    expect(useSubnames({ name: "ens.eth" }).items).type.toBe<ReadonlyArray<IndexerModel.Subname>>()
  })

  it("reject options of another read", () => {
    expect(useText).type.not.toBeCallableWith({ name: "nick.eth" })
  })
})
