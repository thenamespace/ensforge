import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"

import type * as Plan from "../../Plan.ts"
import { progressFromJson, toJson } from "./schema.ts"

// Storage is a Promise interface so stores (`localStorage`, `fetch`, a database client) are written without Effect.

/**
 * Progress kept in memory, for one process.
 *
 * @internal
 */
export const memoryStorage = (): Plan.Storage => {
  const entries = new Map<string, Plan.Progress>()

  return {
    get: async (id) => entries.get(id),
    set: async (progress) => {
      entries.set(progress.plan.id, progress)
    },
    delete: async (id) => {
      entries.delete(id)
    },
    list: async () => [...entries.values()]
  }
}

/**
 * Progress kept in the browser's `localStorage`, all of it as one JSON object under `key`.
 *
 * @internal
 */
export const localStorage = (key: string): Plan.Storage => {
  // Node defines `localStorage` but leaves it undefined without a storage file. Fail on use, not when the client is
  // created, so server code can share the client's options.
  const store = (): Storage => {
    const storage: unknown = Reflect.get(globalThis, "localStorage")
    if (!Predicate.isObject(storage)) throw new Error("localStorage is not available in this environment")

    return globalThis.localStorage
  }
  // Each entry is one progress's own JSON, so an entry another version wrote fails alone when read, and is left
  // out of the list.
  const read = (): Record<string, string> => {
    const parsed: unknown = JSON.parse(store().getItem(key) ?? "{}")

    return Predicate.isObject(parsed) ?
      Object.fromEntries(
        Object.entries(parsed).filter((entry): entry is [string, string] => Predicate.isString(entry[1]))
      ) :
      {}
  }
  const write = (entries: Record<string, string>) => store().setItem(key, JSON.stringify(entries))

  return {
    get: async (id) => {
      const text = read()[id]

      return text === undefined ? undefined : Result.getOrThrow(progressFromJson(text))
    },
    set: async (progress) => {
      write({ ...read(), [progress.plan.id]: toJson(progress) })
    },
    delete: async (id) => {
      const { [id]: _removed, ...rest } = read()
      write(rest)
    },
    list: async () => Arr.filterMap(Object.values(read()), progressFromJson)
  }
}
