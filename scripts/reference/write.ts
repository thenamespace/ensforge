import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"

import type { Api, Model, Package } from "./model.ts"
import { packages, referenceModules } from "./model.ts"
import { renderModulePage, renderPackageIndex, renderPackageMeta, renderReadme, renderTopIndex } from "./page.ts"
import type { Flavor } from "./section.ts"

/** Where the reference goes, relative to the repository root: MDX for the site, Markdown for `ai-docs`. */
export const outputs = {
  site: "apps/docs/.generated/reference",
  markdown: "ai-docs/reference"
} as const

const PackageJson = Schema.fromJsonString(Schema.Struct({ description: Schema.optionalKey(Schema.String) }))

/** What one run wrote: pages per package and the APIs (sections) they render. */
export interface ReferenceSummary {
  readonly pages: ReadonlyArray<readonly [Package, number]>
  readonly apis: number
}

/**
 * Writes the reference of `model` under `root`: one page per module in both flavors, an index and a `meta.json` per
 * package for the site, and the Markdown README. The output folders are replaced, so a removed module leaves no page.
 * Source links point at `repository` (`https://github.com/<owner>/<repo>`) on `main`.
 */
export const writeReference = Effect.fnUntraced(function*(options: {
  readonly root: string
  readonly model: Model
  readonly repository: string
}) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const { model, repository, root } = options

  const sources = new Map<string, string>()
  for (const file of new Set(model.apis.map((api) => api.source.file))) {
    const absolute = path.join(root, file)
    if (yield* fs.exists(absolute)) sources.set(file, yield* fs.readFileString(absolute))
  }
  const sourceUrl = (api: Api) => {
    const line = sources.get(api.source.file)?.slice(0, api.source.range[0]).split("\n").length

    return `${repository}/blob/main/${api.source.file}${line === undefined ? "" : `#L${line}`}`
  }

  // effect-kit-jsdocs 0.1.0 drops a module's leading block when a directive (`"use client"`) precedes it, or when the
  // first statement has TSDoc of its own: read that block from the source instead.
  const withModuleDocs: Model = {
    ...model,
    files: yield* Effect.forEach(model.files, (file) =>
      Effect.gen(function*() {
        const absolute = path.join(root, file.file)
        if (file.moduleJSDoc !== undefined || !(yield* fs.exists(absolute))) return file

        const leading = /^(?:\s*["']use \w+["'];?)*\s*(\/\*\*[\s\S]*?\*\/)/u.exec(yield* fs.readFileString(absolute))

        return leading?.[1] === undefined ? file : { ...file, moduleJSDoc: { raw: leading[1] } }
      }))
  }
  const modules = referenceModules(withModuleDocs)
  const files = new Map<string, string>()
  const page = (flavor: Flavor) => (module: typeof modules[number]) => renderModulePage(module, { flavor, sourceUrl })

  const descriptions: Array<readonly [Package, string]> = []
  for (const pkg of packages) {
    const own = modules.filter((module) => module.pkg === pkg)
    if (own.length === 0) continue

    const manifest = path.join(root, "packages", pkg, "package.json")
    const description = (yield* fs.exists(manifest))
      ? (yield* Schema.decodeUnknownEffect(PackageJson)(yield* fs.readFileString(manifest))).description ?? ""
      : ""
    descriptions.push([pkg, description])

    files.set(path.join(outputs.site, pkg, "index.mdx"), renderPackageIndex(pkg, description, own))
    files.set(path.join(outputs.site, pkg, "meta.json"), renderPackageMeta(pkg, own))
    for (const module of own) {
      files.set(path.join(outputs.site, pkg, `${module.name}.mdx`), page("mdx")(module))
      files.set(path.join(outputs.markdown, pkg, `${module.name}.md`), page("md")(module))
    }
  }

  const top = renderTopIndex(descriptions)
  files.set(path.join(outputs.site, "index.mdx"), top.index)
  files.set(path.join(outputs.site, "meta.json"), top.meta)
  files.set(path.join(outputs.markdown, "README.md"), renderReadme(modules))

  for (const folder of Object.values(outputs)) {
    yield* fs.remove(path.join(root, folder), { recursive: true, force: true })
  }
  for (const [file, content] of files) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, file), content)
  }

  return {
    pages: descriptions.map(([pkg]) => [pkg, modules.filter((module) => module.pkg === pkg).length] as const),
    apis: modules.reduce((count, module) => count + module.sections.length, 0)
  } satisfies ReferenceSummary
})
