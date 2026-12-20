import { gzipSync } from "node:zlib"

import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { globSync } from "glob"
import { build } from "rolldown"

import { ToolFailed } from "../errors.ts"

const Manifest = Schema.fromJsonString(Schema.Struct({
  name: Schema.String,
  publishConfig: Schema.optionalKey(Schema.Struct({
    exports: Schema.optionalKey(Schema.Record(Schema.String, Schema.NullOr(Schema.String)))
  }))
}))

/**
 * Gzipped, minified bytes of a scenario: what an app loads up front, and what it loads on demand. `external` lists the
 * modules left out of the bundle (`viem`, React and their subpaths) that the up-front code imports.
 */
export interface Size {
  readonly initial: number
  readonly lazy: number
  readonly external: ReadonlyArray<string>
}

/**
 * Maps each package under `root/packages` to the files its published exports (`publishConfig.exports`) point at, so a
 * bundle sees the build an app installs rather than the source the workspace exports.
 */
export const publishedExports = Effect.fn("publishedExports")(function*(root: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const packages = new Map<string, (subpath: string) => string | undefined>()
  for (const manifestFile of globSync("packages/*/package.json", { cwd: root, absolute: true })) {
    const manifest = yield* fs.readFileString(manifestFile).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Manifest)))
    const exports = manifest.publishConfig?.exports ?? {}
    const dir = path.dirname(manifestFile)
    const patterns = Arr.sort(
      Arr.flatMap(Object.entries(exports), ([key, target]) => {
        const [prefix, suffix] = key.split("*")
        return prefix === undefined || suffix === undefined ? [] : [{ prefix, suffix, target }]
      }),
      Order.mapInput(Order.flip(Order.Number), (pattern: { readonly prefix: string }) => pattern.prefix.length)
    )

    packages.set(manifest.name, (subpath) => {
      // As in Node: an exact entry wins, then the pattern with the longest prefix, and `null` closes the subpath.
      if (subpath in exports) {
        const target = exports[subpath]
        return target === null || target === undefined ? undefined : path.join(dir, target)
      }
      const match = patterns.find(({ prefix, suffix }) => subpath.startsWith(prefix) && subpath.endsWith(suffix))
      if (match?.target === null || match === undefined) return undefined

      return path.join(
        dir,
        match.target.replace("*", subpath.slice(match.prefix.length, subpath.length - match.suffix.length))
      )
    })
  }

  return packages
})

// Peers an app already ships, so a scenario never counts them.
const shipped = ["viem", "react", "react-dom", "scheduler"]

/**
 * Bundles `source` as an app would: workspace packages from their published build, their dependencies from
 * `node_modules`, and `viem` and React (`react`, `react-dom`, `scheduler`) left out because apps already ship them. Counts the entry and its static imports as
 * initial, and every chunk only a dynamic `import()` reaches as lazy.
 */
export const measure = Effect.fn("measure")(function*(root: string, source: string) {
  const packages = yield* publishedExports(root)

  const result = yield* Effect.tryPromise({
    try: () =>
      build({
        input: "scenario",
        cwd: root,
        external: (id) => shipped.some((name) => id === name || id.startsWith(`${name}/`)),
        plugins: [{
          name: "scenario",
          resolveId: (id) => {
            if (id === "scenario") return id

            const name = id.startsWith("@") ? id.split("/", 2).join("/") : id.split("/", 1)[0] ?? id
            const resolve = packages.get(name)
            if (resolve === undefined) return null

            const file = resolve(`.${id.slice(name.length)}`)
            if (file === undefined) throw new Error(`${id} is not a published export`)

            return file
          },
          load: (id) => id === "scenario" ? source : null
        }],
        output: { format: "esm", minify: true },
        write: false,
        logLevel: "silent"
      }),
    catch: (cause) => ToolFailed.make({ tool: "rolldown", output: String(cause) })
  })

  const chunks = new Map(Arr.flatMap(result.output, (file) => file.type === "chunk" ? [[file.fileName, file]] : []))
  const initial = new Set<string>()
  const external = new Set<string>()
  const pending = Arr.filter([...chunks.values()], (chunk) => chunk.isEntry)
  for (let chunk = pending.pop(); chunk !== undefined; chunk = pending.pop()) {
    if (initial.has(chunk.fileName)) continue

    initial.add(chunk.fileName)
    for (const imported of chunk.imports) {
      const next = chunks.get(imported)
      if (next === undefined) external.add(imported)
      else pending.push(next)
    }
  }

  const gzipped = (files: ReadonlyArray<string>) =>
    files.length === 0 ? 0 : gzipSync(Arr.join(Arr.map(files, (file) => chunks.get(file)?.code ?? ""), "")).length

  return {
    initial: gzipped([...initial]),
    lazy: gzipped(Arr.filter([...chunks.keys()], (file) => !initial.has(file))),
    external: Arr.sort([...external], Order.String)
  } satisfies Size
})
