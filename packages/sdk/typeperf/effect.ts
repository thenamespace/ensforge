// The Effect API: reads in Effect.gen, provided with the client layer.
import { Ensforge, Name, Records } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { mainnet } from "viem/chains"

export const program = Effect.gen(function*() {
  const state = yield* Name.get({ name: "nick.eth" })
  const records = yield* Records.get({ name: "nick.eth", texts: ["url"], addresses: ["eth"] })

  return [state, records] as const
}).pipe(Effect.provide(Ensforge.layer({ chain: mainnet })))
