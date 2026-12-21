import * as Name from "@ensforge/sdk/effect/Name"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as Records from "@ensforge/sdk/Records"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as Stream from "effect/Stream"

import { optionsKey } from "./optionsKey.ts"
import { runtimeFor } from "./runtime.ts"
import { invalidate } from "./subjects.ts"

const TypeId = "~@ensforge/react/internal/watchAtom/WatchInput" as const

// The identity of a watch: the client by its cache key, and the options. Hooks watching the same name alike share one
// watch.
interface WatchInput extends Equal.Equal {
  readonly [TypeId]: typeof TypeId
  readonly client: Ensforge.Ensforge
  readonly options: Name.watch.Options<Records.Selection>
  readonly id: string
}

const InputProto = {
  [TypeId]: TypeId,
  [Equal.symbol](this: WatchInput, that: unknown): boolean {
    return Predicate.hasProperty(that, TypeId) && (that as WatchInput).id === this.id
  },
  [Hash.symbol](this: WatchInput): number {
    return Hash.string(this.id)
  }
}

// Each change after the first refreshes the cached chain reads of the name, and of the accounts that held it before
// and after, so `useName`, `useRecords` and the owner's reads show it too. A server render, and the browser while it
// hydrates, show it idle: a watch has nothing to prefetch.
const family = Atom.family((input: WatchInput) => {
  const atom = runtimeFor(input.client).atom((get) => {
    let previous: Name.Change<Records.Selection> | undefined

    return Name.watch(input.options).pipe(
      Stream.tap((change) =>
        Effect.sync(() => {
          const before = previous
          previous = change
          if (before === undefined) return

          const holders = Arr.flatMap([before.state, change.state], (state) => [state.owner, state.manager])
          invalidate(get.registry, input.client, {
            names: [change.name],
            addresses: Arr.filter(holders, Predicate.isNotNull),
            chainId: input.client.chain.id,
            indexer: false
          })
        })
      )
    )
  })

  return Atom.withServerValue(atom, () => AsyncResult.initial(false))
})

/**
 * The atom of one name's watch: its latest change, shared by every hook that watches the name with the same options
 * and a client that answers alike. It runs while a hook reads it, and refreshes the name's cached reads as it changes.
 *
 * @internal
 */
export const watchAtom = <const S extends Records.Selection>(
  client: Ensforge.Ensforge,
  options: Name.watch.Options<S>
): Atom.Atom<AsyncResult.AsyncResult<Name.Change<S>, EnsforgeError.EnsforgeError>> => {
  const input = Object.create(InputProto)
  input.client = client
  input.options = options
  input.id = `${Ensforge.cacheKey(client)}:Name.watch:${optionsKey(options)}`

  // The stream never ends, so it never fails with `NoSuchElementError`; the family erases the selection.
  return family(input) as Atom.Atom<AsyncResult.AsyncResult<Name.Change<S>, EnsforgeError.EnsforgeError>>
}
