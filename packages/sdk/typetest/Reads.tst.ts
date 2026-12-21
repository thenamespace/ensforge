import type { ContentHash, Ensforge, EnsforgeError, Name, Resolver } from "@ensforge/sdk"
import { Records } from "@ensforge/sdk"
import {
  type Ensforge as EffectEnsforge,
  Name as EffectName,
  Records as EffectRecords,
  Resolver as EffectResolver
} from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"
import type { Address, Hex } from "viem"

declare const ens: Ensforge.Ensforge

type Read<A> = Effect.Effect<A, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>

describe("Records.get", () => {
  it("narrows the result to the selection", async () => {
    const records = await Records.get(ens, {
      name: "nick.eth",
      texts: ["avatar", "url"],
      addresses: ["eth", 60n, "btc", 0n],
      contentHash: true,
      interfaces: ["0x01ffc9a7"]
    })

    expect(records).type.toBe<
      Records.Records<{
        readonly texts: readonly ["avatar", "url"]
        readonly addresses: readonly ["eth", 60n, "btc", 0n]
        readonly contentHash: true
        readonly interfaces: readonly ["0x01ffc9a7"]
      }>
    >()
    expect(records.texts).type.toBe<{ readonly avatar: string | null; readonly url: string | null }>()
    expect(records.addresses).type.toBe<{
      readonly eth: Address | null
      readonly "60": Address | null
      readonly btc: string | null
      readonly "0": string | null
    }>()
    expect(records.contentHash).type.toBe<ContentHash.Decoded | null>()
    expect(records.interfaces).type.toBe<{ readonly "0x01ffc9a7": Address | null }>()
    expect(records).type.not.toHaveProperty("abi")
  })

  it("has only the resolver for an empty selection", async () => {
    const records = await Records.get(ens, { name: "nick.eth" })

    expect(records).type.toBe<Records.Records<{}>>()
    expect(records.resolver).type.toBe<Address | null>()
    expect(records).type.not.toHaveProperty("texts")
  })

  it("narrows the same way in the Effect API", () => {
    expect(EffectRecords.get({ name: "nick.eth", data: ["key"], abi: true })).type.toBe<
      Read<Records.Records<{ readonly data: readonly ["key"]; readonly abi: true }>>
    >()
  })

  it("rejects a selection of the wrong type", () => {
    expect(Records.get).type.not.toBeCallableWith(ens, { name: "nick.eth", texts: "avatar" })
    expect(Records.get).type.not.toBeCallableWith(ens, { name: "nick.eth", contentHash: false })
  })
})

describe("Records.getAddress", () => {
  it("is an Address for EVM coins and a string for the others", async () => {
    expect(await Records.getAddress(ens, { name: "nick.eth" })).type.toBe<Address | null>()
    expect(await Records.getAddress(ens, { name: "nick.eth", coin: 60n })).type.toBe<Address | null>()
    expect(await Records.getAddress(ens, { name: "nick.eth", coin: { chainId: 8453 } })).type.toBe<Address | null>()
    expect(await Records.getAddress(ens, { name: "nick.eth", coin: "btc" })).type.toBe<string | null>()
  })

  it("drops null with strict", async () => {
    expect(await Records.getAddress(ens, { name: "nick.eth", strict: true })).type.toBe<Address>()
    expect(EffectRecords.getAddress({ name: "nick.eth", coin: "btc", strict: true })).type.toBe<Read<string>>()
  })

  it("rejects a coin given as a number", () => {
    expect(Records.getAddress).type.not.toBeCallableWith(ens, { name: "nick.eth", coin: 60 })
  })
})

describe("single record reads", () => {
  it("answer null unless strict", async () => {
    expect(await Records.getText(ens, { name: "nick.eth", key: "url" })).type.toBe<string | null>()
    expect(await Records.getText(ens, { name: "nick.eth", key: "url", strict: true })).type.toBe<string>()
    expect(await Records.getContentHash(ens, { name: "nick.eth" })).type.toBe<ContentHash.Decoded | null>()
    expect(await Records.getContentHash(ens, { name: "nick.eth", strict: true })).type.toBe<ContentHash.Decoded>()
    expect(await Records.getAvatar(ens, { name: "nick.eth" })).type.toBe<string | null>()
    expect(EffectRecords.getAvatar({ name: "nick.eth", strict: true })).type.toBe<Read<string>>()
    expect(await Records.getHeader(ens, { name: "nick.eth" })).type.toBe<string | null>()
    expect(EffectRecords.getHeader({ name: "nick.eth", strict: true })).type.toBe<Read<string>>()
    expect(EffectRecords.getText({ name: "nick.eth", key: "url" })).type.toBe<Read<string | null>>()
  })
})

describe("Resolver reads", () => {
  it("answer null unless strict", () => {
    expect(EffectResolver.get({ name: "nick.eth" })).type.toBe<Read<Resolver.Info | null>>()
    expect(EffectResolver.get({ name: "nick.eth", strict: true })).type.toBe<Read<Resolver.Info>>()
    expect(EffectResolver.getLink({ name: "nick.eth", strict: true })).type.toBe<Read<Resolver.Link>>()
  })
})

describe("Name reads", () => {
  it("return the state and location", () => {
    expect(EffectName.get({ name: "nick.eth" })).type.toBe<Read<Name.State>>()
    expect(EffectName.getLocation({ name: "nick.eth" })).type.toBe<Read<Name.Location | null>>()
    expect(EffectName.getLabel({ labelhash: "0x00" as Hex })).type.toBe<Read<string | null>>()
  })

  it("keeps Normalized apart from a plain string", () => {
    expect<string>().type.not.toBeAssignableTo<Name.Normalized>()
  })
})
