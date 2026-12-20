import type { Ensforge, EnsforgeError } from "@ensforge/sdk"
import { Event } from "@ensforge/sdk"
import { type Ensforge as EffectEnsforge, Event as EffectEvent } from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import type * as Stream from "effect/Stream"
import { describe, expect, it } from "tstyche"

declare const ens: Ensforge.Ensforge

describe("Event", () => {
  it("decodes synchronously in the Promise API and as an infallible effect in the Effect API", () => {
    expect(Event.decode(ens, { logs: [] })).type.toBe<ReadonlyArray<Event.Event>>()
    expect(EffectEvent.decode({ logs: [] })).type.toBe<
      Effect.Effect<ReadonlyArray<Event.Event>, never, EffectEnsforge.Ensforge>
    >()
  })

  it("reads history as a Promise and as an effect", () => {
    expect(Event.get(ens, { name: "nick.eth", fromBlock: 1n })).type.toBe<Promise<ReadonlyArray<Event.Event>>>()
    expect(EffectEvent.get({ name: "nick.eth", fromBlock: 1n, toBlock: "latest", types: ["record"] })).type.toBe<
      Effect.Effect<ReadonlyArray<Event.Event>, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>
    >()
    expect(Event.get).type.not.toBeCallableWith(ens, { name: "nick.eth", fromBlock: 1n, types: ["records"] })
  })

  it("watches with callbacks returning an unsubscribe in the Promise API, and as a stream in the Effect API", () => {
    expect(Event.watch(ens, { name: "nick.eth", onEvents: () => {} })).type.toBe<() => void>()
    expect(EffectEvent.watch({ name: "nick.eth", pollingInterval: "1 second" })).type.toBe<
      Stream.Stream<Event.Event, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>
    >()
    expect(Event.watch).type.not.toBeCallableWith(ens, { name: "nick.eth" })
  })
})
