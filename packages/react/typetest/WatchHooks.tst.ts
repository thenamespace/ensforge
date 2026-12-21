import { useWatchName } from "@ensforge/react"
import type { EnsforgeError, Name } from "@ensforge/sdk"
import { describe, expect, it } from "tstyche"

describe("useWatchName", () => {
  it("returns the latest change, with records narrowed to the selection", () => {
    const { data, error } = useWatchName({ name: "nick.eth", records: { texts: ["url"] } })

    expect(data?.state).type.toBe<Name.State | undefined>()
    expect(data?.records?.texts.url).type.toBe<string | null | undefined>()
    expect(data?.changed).type.toBe<ReadonlyArray<Name.Change.Field> | undefined>()
    expect(error).type.toBe<EnsforgeError.EnsforgeError | undefined>()
  })

  it("rejects a field outside the selection", () => {
    const { data } = useWatchName({ name: "nick.eth", records: { texts: ["url"] } })

    expect<NonNullable<NonNullable<typeof data>["records"]>>().type.not.toHaveProperty("addresses")
  })
})
