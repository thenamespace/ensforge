import { Ensforge, Name } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import type * as Stream from "effect/Stream"
import { describe, expect, it } from "tstyche"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

describe("Name.watch", () => {
  it("narrows each change's records to the selection in both APIs", () => {
    Name.watch(ens, {
      name: "nick.eth",
      records: { texts: ["url"] },
      onChange: (change) => {
        expect(change.records?.texts.url).type.toBe<string | null | undefined>()
      }
    })

    expect(Effects.Name.watch({ name: "nick.eth", records: { addresses: ["eth"] } })).type.toBe<
      Stream.Stream<
        Name.Change<{ readonly addresses: readonly ["eth"] }>,
        Effects.EnsforgeError.EnsforgeError,
        Effects.Ensforge.Ensforge
      >
    >()
  })

  it("returns the function that stops watching", () => {
    expect(Name.watch(ens, { name: "nick.eth", onChange: () => {} })).type.toBe<() => void>()
  })
})
