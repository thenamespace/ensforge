import type { Ensforge, EnsforgeError, IndexerModel } from "@ensforge/sdk"
import { Indexer, IndexerFallback } from "@ensforge/sdk"
import { type Ensforge as EffectEnsforge, Indexer as EffectIndexer } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import { describe, expect, it } from "tstyche"

declare const ens: Ensforge.Ensforge

type Read<A> = Effect.Effect<A, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>
type Name = IndexerModel.Result<IndexerModel.IndexedNameDetail>

describe("Indexer reads", () => {
  it("answer null for one resource unless strict", async () => {
    expect(await Indexer.getName(ens, { name: "nick.eth" })).type.toBe<Name | null>()
    expect(await Indexer.getName(ens, { name: "nick.eth", strict: true })).type.toBe<Name>()
    expect(EffectIndexer.getName({ name: "nick.eth" })).type.toBe<Read<Name | null>>()
    expect(EffectIndexer.getName({ name: "nick.eth", strict: true })).type.toBe<Read<Name>>()
    expect(await Indexer.getRecords(ens, { name: "nick.eth", strict: true })).type.toBe<
      IndexerModel.Result<IndexerModel.IndexedRecords>
    >()
    expect(await Indexer.getNamespace(ens)).type.toBe<IndexerModel.Result<IndexerModel.NamespaceInfo> | null>()
  })

  it("take a name or an address for history, and one subject for permissions", () => {
    expect(Indexer.getHistory).type.toBeCallableWith(ens, { name: "nick.eth", includeChildRegistrations: true })
    expect(Indexer.getHistory).type.toBeCallableWith(ens, { address: "0x01", relation: ["owner"] })
    expect(Indexer.getHistory).type.not.toBeCallableWith(ens, { name: "nick.eth", relation: ["owner"] })
    expect(Indexer.getPermissions).type.toBeCallableWith(ens, { registry: { address: "0x01" } })
    expect(Indexer.getPermissions).type.not.toBeCallableWith(ens, { name: "nick.eth", address: "0x01" })
  })

  it("take an abort signal only in the Promise API", () => {
    expect(Indexer.getStatus).type.toBeCallableWith(ens, { signal: AbortSignal.timeout(1000) })
    expect(EffectIndexer.getSubnames).type.not.toBeCallableWith({ name: "nick.eth", signal: AbortSignal.timeout(1) })
  })
})

describe("Indexer adapters", () => {
  it("take only the methods they serve, with draft answers", () => {
    expect(Indexer.make).type.toBeCallableWith({
      id: "custom",
      getStatus: () => Effect.succeed({ status: "ready" as const, chains: {} })
    })
    expect(Indexer.fromPromise).type.toBeCallableWith({
      id: "custom",
      getName: async () => null
    })
    expect(Indexer.make).type.not.toBeCallableWith({ id: "custom", getStatus: () => Effect.succeed({}) })
  })

  it("fall back over at least one indexer", () => {
    expect(IndexerFallback.make).type.not.toBeCallableWith([])
  })
})

describe("Indexer.paginate", () => {
  it("iterates pages in the Promise API and streams them in the Effect API", () => {
    expect(Indexer.paginate((options) => Indexer.getSubnames(ens, options), { name: "nick.eth" })).type.toBe<
      AsyncIterable<IndexerModel.Page<IndexerModel.Subname>>
    >()
    expect(EffectIndexer.paginate(EffectIndexer.getSubnames, { name: "nick.eth" })).type.toBe<
      Stream.Stream<IndexerModel.Page<IndexerModel.Subname>, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>
    >()
  })
})
