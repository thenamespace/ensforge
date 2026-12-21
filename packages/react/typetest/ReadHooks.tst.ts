import {
  IndexerReads,
  type InfiniteReadResult,
  type ReadResult,
  RecordsReads,
  type SuspenseReadResult,
  useInfiniteRead,
  useRead,
  useReads,
  useSuspenseRead
} from "@ensforge/react"
import type { EnsforgeError, IndexerModel } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"

describe("useRead", () => {
  it("types data and error from the read", () => {
    expect(useRead(RecordsReads.getText, { name: "nick.eth", key: "url" })).type.toBe<
      ReadResult<string | null, EnsforgeError.EnsforgeError>
    >()
  })

  it("takes undefined options, and rejects options of another shape", () => {
    expect(useRead).type.toBeCallableWith(RecordsReads.getText, undefined)
    expect(useRead).type.not.toBeCallableWith(RecordsReads.getText, { name: "nick.eth" })
  })
})

describe("useReads", () => {
  it("maps reads to a tuple of results", () => {
    const results = useReads(
      [[RecordsReads.getText, { name: "a.eth", key: "url" }], [
        RecordsReads.getAddress,
        { name: "a.eth" }
      ]] as const
    )

    expect(results[0].data).type.toBe<string | null | undefined>()
    expect(results).type.toHaveProperty("1")
    expect(results).type.not.toHaveProperty("2")
  })
})

describe("useSuspenseRead", () => {
  it("has the value without undefined", () => {
    expect(useSuspenseRead(RecordsReads.getText, { name: "nick.eth", key: "url" })).type.toBe<
      SuspenseReadResult<string | null>
    >()
  })
})

describe("useInfiniteRead", () => {
  it("types pages and items of a paged read, and takes no cursor", () => {
    const result = useInfiniteRead(IndexerReads.getSubnames, { name: "ens.eth" })

    expect(result).type.toBe<
      InfiniteReadResult<
        IndexerModel.Page<IndexerModel.Subname>,
        IndexerModel.Subname,
        EnsforgeError.EnsforgeError
      >
    >()
    expect(useInfiniteRead).type.not.toBeCallableWith(RecordsReads.getText, { name: "ens.eth", key: "url" })
  })
})
