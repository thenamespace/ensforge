import * as Indexer from "@ensforge/sdk/effect/Indexer"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Equal from "effect/Equal"
import * as Hash from "effect/Hash"
import * as Predicate from "effect/Predicate"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

import * as Read from "../Read.ts"
import { whileAccount } from "./account.ts"
import { runtimeFor } from "./runtime.ts"
import { serverGate } from "./server.ts"
import { reactivity, reactivityKeys, subjectsOf } from "./subjects.ts"

const TypeId = "~@ensforge/react/internal/pagesAtom/PagesInput" as const

interface PagesInput extends Equal.Equal {
  readonly [TypeId]: typeof TypeId
  readonly client: Ensforge.Ensforge
  readonly read: Read.Read.Any
  readonly options: object
  readonly key: string
}

const InputProto = {
  [TypeId]: TypeId,
  [Equal.symbol](this: PagesInput, that: unknown): boolean {
    return Predicate.hasProperty(that, TypeId) && (that as PagesInput).key === this.key
  },
  [Hash.symbol](this: PagesInput): number {
    return Hash.string(this.key)
  }
}

const family = Atom.family((input: PagesInput) => {
  const runtime = runtimeFor(input.client)
  // `paginate` reads only a page's `cursor` and `hasMore`; it is typed over the indexer's own pages.
  // The account is the list's, not the one connected when a later page loads.
  const keepAccount = whileAccount(input.client)
  const pages = runtime.pull(
    Indexer.paginate((options: object) => keepAccount(input.read.run(options)), input.options)
  )

  // Pages refresh, and start over from the first, when a write touches the list's subjects or those of a loaded item
  // (an account's names when an operator moves one away).
  const followed = Atom.transform(pages, (get) => {
    const service = AsyncResult.getOrThrow(get(reactivity))
    let unregister: (() => void) | undefined
    const follow = (result: Atom.Type<typeof pages>) => {
      const value = AsyncResult.isSuccess(result) ? result.value : undefined
      unregister?.()
      unregister = service.registerUnsafe(
        reactivityKeys(subjectsOf(input.client, input.read, input.options, value)),
        () => get.refresh(pages)
      )

      return result
    }

    get.addFinalizer(() => unregister?.())
    get.subscribe(pages, (result) => get.setSelf(follow(result)))

    return follow(get.once(pages))
  })

  // Like reads: a server render without a prefetch leaves the list loading.
  return serverGate(Atom.setIdleTTL(followed, "1 minute"), pages)
})

/**
 * The pages of a paged read as an atom: its value holds every page loaded so far, and writing `undefined` to it loads
 * the next one. One atom per client (chain, account and indexer), read and options.
 *
 * @internal
 */
export const pagesAtom = <
  O,
  P extends { readonly items: ReadonlyArray<unknown>; readonly cursor: string | null; readonly hasMore: boolean },
  E
>(
  client: Ensforge.Ensforge,
  read: Read.Read<O & { readonly cursor?: string | undefined }, P, E>,
  options: O
): Atom.Writable<Atom.PullResult<P, E>, void> => {
  const self = Object.create(InputProto)
  self.client = client
  self.read = read
  self.options = Predicate.isObject(options) ? options : {}
  self.key = Read.keyOf(read, client, options)

  // The family erases the read's types; `read` restores them.
  return family(self) as unknown as Atom.Writable<Atom.PullResult<P, E>, void>
}
