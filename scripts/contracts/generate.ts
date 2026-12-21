import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Result from "effect/Result"

import { writeFormatted } from "../codegen/formatted.ts"
import { CheckFailed, SetupError } from "../errors.ts"
import { type Abi, itemsOfType, merge, pick } from "./abi.ts"
import { Upstream } from "./fetch.ts"
import { entryFile, groupFile, groupOf, renderEntry, renderGroup } from "./render.ts"
import type { Entry } from "./sources.ts"

/** What `contracts generate` renders and where. */
export interface GenerateOptions {
  readonly check: boolean
  /** The folder the ABI files are written to (`packages/contracts/src/abis`). */
  readonly out: string
  /** The folder of carried ABIs (`scripts/contracts/carried`). */
  readonly carried: string
  readonly entries: { readonly [key: string]: Entry }
  readonly groups: { readonly [group: string]: string }
}

/**
 * Renders every entry's ABI and every group module into `out`, formatted with dprint, and removes files no entry
 * produces. With `check`, writes nothing and fails naming each stale or extra file.
 */
export const generateAbis = Effect.fn("contracts.generate")(
  function*(options: GenerateOptions) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const upstream = yield* Upstream

    const keys = Object.keys(options.entries)
    const problems: Array<string> = []
    const abis = new Map<string, Abi>()

    const readCarried = Effect.fnUntraced(function*(key: string) {
      const file = path.join(options.carried, `${key}.json`)
      const text = yield* fs.readFileString(file)
      return yield* Effect.try({
        try: () => JSON.parse(text) as Abi,
        catch: () => SetupError.make({ message: `${file}: not JSON` })
      })
    })

    // Records, Sourcify and carried ABIs first: picks and unions are built from them.
    const direct = yield* Effect.forEach(
      Arr.filter(keys, (key) => {
        const kind = options.entries[key]!.source.kind
        return kind === "records" || kind === "sourcify" || kind === "carried"
      }),
      Effect.fnUntraced(function*(key) {
        const source = options.entries[key]!.source
        if (source.kind === "records") {
          return [key, merge(yield* Effect.forEach(source.records, upstream.recordAbi))] as const
        }
        if (source.kind === "sourcify") {
          return [key, yield* upstream.sourcifyAbi(source.chainId, source.address)] as const
        }
        return [key, yield* readCarried(key)] as const
      }),
      { concurrency: 8 }
    )
    for (const [key, abi] of direct) abis.set(key, abi)

    for (const key of keys) {
      const source = options.entries[key]!.source
      if (source.kind === "pick") {
        const from = abis.get(source.from)
        if (from === undefined) {
          problems.push(`${key}: picks from ${source.from}, which is not a records, Sourcify or carried entry`)
          continue
        }
        const picked = pick(from, source.names)
        if (Result.isFailure(picked)) problems.push(`${key}: ${source.from} has no ${Arr.join(picked.failure, ", ")}`)
        else abis.set(key, picked.success)
      }
      if (source.kind === "union") {
        const members = Arr.filter(Arr.fromIterable(abis), ([member]) => /^v[12]\//.test(member))
        abis.set(
          key,
          itemsOfType([...Arr.map(members, ([, abi]) => abi), yield* readCarried(source.extra)], source.type)
        )
      }
    }
    if (problems.length > 0) return yield* CheckFailed.make({ check: "contracts generate", problems })

    const outputs = new Map<string, string>()
    for (const key of keys) {
      outputs.set(path.join(options.out, entryFile(key)), renderEntry(key, options.entries[key]!, abis.get(key)!))
    }
    for (const [group, summary] of Object.entries(options.groups)) {
      if (group.endsWith("/interfaces")) continue
      const interfaces = `${group}/interfaces`
      const members = (inGroup: string) => Arr.filter(keys, (key) => groupOf(key) === inGroup)
      outputs.set(
        path.join(options.out, groupFile(group)),
        renderGroup(
          group,
          summary,
          members(group),
          options.groups[interfaces] === undefined
            ? undefined
            : { group: interfaces, summary: options.groups[interfaces] }
        )
      )
      if (options.groups[interfaces] !== undefined) {
        outputs.set(
          path.join(options.out, groupFile(interfaces)),
          renderGroup(interfaces, options.groups[interfaces], members(interfaces), undefined)
        )
      }
    }

    const existing = (yield* fs.exists(options.out))
      ? Arr.map(
        Arr.filter(yield* fs.readDirectory(options.out, { recursive: true }), (file) => file.endsWith(".ts")),
        (file) => path.join(options.out, file)
      )
      : []
    const extra = Arr.filter(existing, (file) => !outputs.has(file))
    if (options.check && extra.length > 0) {
      return yield* CheckFailed.make({
        check: "contracts generate --check",
        problems: [...Arr.map(extra, (file) => `${file}: no entry generates it`), "run `pnpm contracts:generate`"]
      })
    }
    for (const file of extra) yield* fs.remove(file)

    yield* writeFormatted({
      name: "contracts generate",
      outputs,
      check: options.check,
      fix: "run `pnpm contracts:generate` and commit the result"
    })
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)
