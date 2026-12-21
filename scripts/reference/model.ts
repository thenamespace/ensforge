import * as Arr from "effect/Array"
import * as Schema from "effect/Schema"

const Text = Schema.NullOr(Schema.String)

/** One API of the jsdocs model (`.data/jsdocs.json`), with the fields the reference reads. */
export const Api = Schema.Struct({
  kind: Schema.Literals(["root-declaration", "namespace", "namespace-declaration", "member"]),
  moduleName: Schema.String,
  apiName: Schema.String,
  localName: Schema.String,
  signature: Text,
  parentApiName: Text,
  importable: Schema.Boolean,
  namespacePath: Schema.Array(Schema.String),
  source: Schema.Struct({ file: Schema.String, range: Schema.Tuple([Schema.Number, Schema.Number]) }),
  description: Schema.Struct({ short: Schema.String, whenToUse: Text, details: Text, gotchas: Text }),
  examples: Schema.Array(Schema.Struct({ title: Schema.String, body: Text, code: Schema.String })),
  tags: Schema.Struct({ category: Text, since: Text, stability: Schema.String, deprecated: Text, default: Text }),
  see: Schema.Array(Schema.Struct({ text: Schema.String }))
})

/** One API of the jsdocs model. */
export type Api = typeof Api.Type

/** The jsdocs model: each source file with its module TSDoc and import path, and every API. */
export const Model = Schema.Struct({
  inputHash: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      file: Schema.String,
      moduleJSDoc: Schema.optionalKey(Schema.Struct({ raw: Schema.String })),
      imports: Schema.Struct({
        module: Schema.String,
        barrel: Schema.NullOr(
          Schema.Struct({ type: Schema.Literals(["namespace", "flat"]), module: Schema.String })
        )
      })
    })
  ),
  apis: Schema.Array(Api)
})

/** The jsdocs model. */
export type Model = typeof Model.Type

/** The packages the reference covers, in the order the sidebar lists them. */
export const packages = ["sdk", "contracts", "react", "testing"] as const

/** A package the reference covers. */
export type Package = typeof packages[number]

/**
 * What one API of a module declares under a name: its declarations (a name can be a type and a value), the types of
 * its namespace (`Records.get.Parameters`) and the documented members of each, by the parent's `apiName`.
 */
export interface Side {
  readonly declarations: ReadonlyArray<Api>
  readonly types: ReadonlyArray<Api>
  readonly members: ReadonlyMap<string, ReadonlyArray<Api>>
}

/** One name of a module page. `api` is the module's only API, or the sdk's Promise API; `effect` the sdk's Effect API. */
export interface Section {
  readonly name: string
  readonly category: string
  readonly api: Side | undefined
  readonly effect: Side | undefined
}

/** One page of the reference: a module, with the Promise and Effect APIs of an sdk module together. */
export interface ReferenceModule {
  readonly pkg: Package
  readonly name: string
  readonly importPath: string
  readonly effectImportPath: string | undefined
  /** The module's TSDoc as Markdown, without its tags. */
  readonly description: string
  readonly since: string | undefined
  readonly stability: string | undefined
  /** The import of each API, Promise first. */
  readonly imports: ReadonlyArray<string>
  readonly sections: ReadonlyArray<Section>
}

/** The module TSDoc's text without its comment markers, split into the description and its tags. */
export const parseModuleJSDoc = (raw: string): { readonly description: string; readonly tags: Map<string, string> } => {
  const lines = raw
    .replace(/^\/\*\*/u, "")
    .replace(/\*\/$/u, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\* ?/u, ""))
  const tagStart = lines.findIndex((line) => line.startsWith("@"))
  const tags = new Map<string, string>()
  for (const line of tagStart === -1 ? [] : lines.slice(tagStart)) {
    const match = /^@(\w+)\s*(.*)$/u.exec(line)
    if (match !== null) tags.set(match[1] ?? "", match[2] ?? "")
  }

  return {
    description: (tagStart === -1 ? lines : lines.slice(0, tagStart))
      .join("\n")
      .replace(/```ts import\.meta\.vitest/gu, "```ts")
      .trim(),
    tags
  }
}

/** The members and namespace types of one module, and its root declarations, as sections. */
const sectionsOf = (apis: ReadonlyArray<Api>): Array<Section> => {
  const members = new Map<string, Array<Api>>()
  const types = new Map<string, Array<Api>>()
  for (const api of apis) {
    if (api.kind === "member" && api.parentApiName !== null) {
      members.set(api.parentApiName, [...(members.get(api.parentApiName) ?? []), api])
    }
    const root = api.namespacePath[0]
    if (api.kind === "namespace-declaration" && root !== undefined) {
      types.set(root, [...(types.get(root) ?? []), api])
    }
  }

  const roots = apis.filter((api) => api.kind === "root-declaration" && api.importable)
  const rootNames = new Set(roots.map((api) => api.apiName))
  // A namespace without a value of its name (`Abis.v1`, `Indexer.Query`) is a section of its own.
  const namespaces = apis.filter((api) =>
    api.kind === "namespace" && api.namespacePath.length === 1 && !rootNames.has(api.apiName)
  )

  return Arr.map(Arr.dedupe([...roots, ...namespaces].map((api) => api.apiName)), (name) => {
    const declarations = [...roots, ...namespaces].filter((api) => api.apiName === name)

    return {
      name,
      category: declarations[0]?.tags.category ?? "namespaces",
      api: { declarations, types: types.get(name) ?? [], members },
      effect: undefined
    }
  })
}

/** Pairs the sections of an sdk module's Promise API with its Effect API's: names in both share a section. */
const pairSections = (promise: ReadonlyArray<Section>, effect: ReadonlyArray<Section>): Array<Section> => {
  const effectByName = new Map(effect.map((section) => [section.name, section]))
  const promiseNames = new Set(promise.map((section) => section.name))

  return [
    ...promise.map((section) => ({ ...section, effect: effectByName.get(section.name)?.api })),
    ...effect.filter((section) => !promiseNames.has(section.name)).map((section) => ({
      ...section,
      api: undefined,
      effect: section.api
    }))
  ]
}

/**
 * Groups the model into reference pages: one per public module of each package, the sdk's `effect/<M>` module on
 * its Promise twin's page. Barrels are skipped: they only re-export the modules.
 */
export const referenceModules = (model: Model): Array<ReferenceModule> => {
  const apisByModule = Arr.groupBy(model.apis, (api) => api.moduleName)
  const fileOf = (module: string) => model.files.find((file) => file.imports.module === module)
  const modules: Array<ReferenceModule> = []

  for (const pkg of packages) {
    const prefix = `@ensforge/${pkg}/`
    const names = Arr.dedupe(
      Object.keys(apisByModule)
        .filter((module) => module.startsWith(prefix))
        .map((module) => module.slice(prefix.length).replace(/^effect\//u, ""))
        .filter((name) => name !== "effect")
    )

    for (const name of names) {
      const importPath = `${prefix}${name}`
      const effectPath = pkg === "sdk" ? `${prefix}effect/${name}` : undefined
      const promiseSections = sectionsOf(apisByModule[importPath] ?? [])
      const effectSections = effectPath === undefined ? [] : sectionsOf(apisByModule[effectPath] ?? [])
      const file = fileOf(importPath) ?? (effectPath === undefined ? undefined : fileOf(effectPath))
      const parsed = file?.moduleJSDoc === undefined ? undefined : parseModuleJSDoc(file.moduleJSDoc.raw)
      const sections = pairSections(promiseSections, effectSections)
      const exported = sections.map((section) => section.name)
      const importOf = (module: string) => {
        const barrel = fileOf(module)?.imports.barrel ?? null
        if (barrel === null) return `import * as ${name} from "${module}"`

        return barrel.type === "namespace"
          ? `import { ${name} } from "${barrel.module}"`
          : `import { ${exported.join(", ")} } from "${barrel.module}"`
      }
      const effectImportPath = effectPath !== undefined && apisByModule[effectPath] !== undefined
        ? effectPath
        : undefined

      modules.push({
        pkg,
        name,
        importPath,
        effectImportPath,
        description: parsed?.description ?? `Exports ${exported.map((api) => `\`${api}\``).join(", ")}.`,
        since: parsed?.tags.get("since"),
        stability: parsed?.tags.get("stability"),
        imports: [
          ...(apisByModule[importPath] === undefined ? [] : [importOf(importPath)]),
          ...(effectImportPath === undefined ? [] : [importOf(effectImportPath)])
        ],
        sections
      })
    }
  }

  return modules
}
