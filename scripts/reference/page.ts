import * as Arr from "effect/Array"
import * as Order from "effect/Order"

import type { Package, ReferenceModule } from "./model.ts"
import { codeBlock, prose, renderSection } from "./section.ts"
import type { RenderContext } from "./section.ts"

/**
 * The order of categories on a page: what builds and runs first, then data, then failures. Categories not listed
 * follow in alphabetical order, before models.
 */
const categoryOrder = [
  "constructors",
  "layers",
  "services",
  "declarations",
  "accounts",
  "names",
  "contracts",
  "deployments",
  "reading",
  "writing",
  "sending",
  "progress",
  "routes",
  "executors",
  "signing",
  "hooks",
  "components",
  "combinators",
  "getters",
  "predicates",
  "validation",
  "normalization",
  "hashing",
  "encoding",
  "decoding",
  "parsing",
  "converting"
]
const categoryTail = ["schemas", "options", "models", "constants", "namespaces", "type IDs", "errors", "guards"]

/** Sorts categories by `categoryOrder`, then unknown ones alphabetically, then `categoryTail`. */
export const sortCategories = (categories: ReadonlyArray<string>): Array<string> => {
  const rank = (category: string) => {
    const head = categoryOrder.indexOf(category)
    if (head !== -1) return head
    const tail = categoryTail.indexOf(category)

    return tail === -1 ? categoryOrder.length : categoryOrder.length + 1 + tail
  }

  return Arr.sort(
    Arr.dedupe(categories),
    Order.combine(Order.mapInput(Order.Number, rank), Order.String)
  )
}

/** The sdk's modules by domain, in sidebar order; errors and modules not listed follow. */
const sdkGroups: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
  ["Client", ["Ensforge", "Wagmi"]],
  ["Names and records", [
    "Name",
    "Records",
    "Resolver",
    "PrimaryName",
    "CoinType",
    "ContentHash",
    "InteropAddress",
    "Dns",
    "Event",
    "AgentRegistration"
  ]],
  ["Registration", ["Registration", "Subname", "Registry", "Wrapper", "Migration"]],
  ["Permissions", ["Permission", "Role", "Approval"]],
  ["Transactions", ["Write", "Plan"]],
  ["Smart accounts", ["Hca", "HcaExecutor", "HcaGovernance", "HcaSession"]],
  ["Indexers", ["Indexer", "IndexerBigname", "IndexerGoldsky", "IndexerFallback", "IndexerModel"]]
]

const isError = (module: string) => module.endsWith("Error")

/** The sidebar groups of a package's modules: the sdk by domain, react by kind, the others alphabetically. */
export const moduleGroups = (
  pkg: Package,
  modules: ReadonlyArray<string>
): Array<readonly [string | undefined, ReadonlyArray<string>]> => {
  const sorted = Arr.sort(modules, Order.String)
  const known = new Set(sdkGroups.flatMap(([, names]) => names))
  const groups: Array<readonly [string | undefined, ReadonlyArray<string>]> = pkg === "sdk"
    ? [
      ...sdkGroups.map(([title, names]) => [title, names.filter((name) => modules.includes(name))] as const),
      ["More", sorted.filter((name) => !known.has(name) && !isError(name))]
    ]
    : pkg === "react"
    ? [
      ["Core", sorted.filter((name) => !/(Hooks|Reads)$/u.test(name))],
      ["Hooks", sorted.filter((name) => name.endsWith("Hooks"))],
      ["Read declarations", sorted.filter((name) => name.endsWith("Reads"))]
    ]
    : [[undefined, sorted.filter((name) => !isError(name))]]

  return [...groups, ["Errors", sorted.filter(isError)] as const].filter(([, names]) => names.length > 0)
}

/** The first paragraph of a module's description, on one line, for frontmatter and index lists. */
export const summaryOf = (module: ReferenceModule): string =>
  (module.description.split(/\n\s*\n/u)[0] ?? "").replace(/\s*\n\s*/gu, " ").trim()

/**
 * A module's meta description: the summary's first sentence, so search results show it whole. A sentence ends at a
 * period followed by a capital or a backtick, so `Records.get` and "e.g." stay inside it.
 */
const metaDescriptionOf = (module: ReferenceModule): string => {
  const summary = summaryOf(module)

  return /^.+?[.!?](?=\s+[A-Z`])/u.exec(summary)?.[0] ?? summary
}

/** The heading of a category: its name with a capital first letter. */
const categoryTitle = (category: string) => `${category.charAt(0).toUpperCase()}${category.slice(1)}`

/** The reasons of an error module: its `errors` other than the error itself, each linked to its section. */
const reasonsOf = (module: ReferenceModule, context: RenderContext): string => {
  if (!isError(module.name)) return ""
  const reasons = module.sections.filter((section) => section.category === "errors" && section.name !== module.name)
  if (reasons.length === 0) return ""

  return Arr.join([
    "## Reasons",
    Arr.join(
      reasons.map(({ api, name }) =>
        `- [\`${name}\`](#${name.toLowerCase()}): ${
          prose(api?.declarations[0]?.description.short ?? "", context.flavor)
        }`
      ),
      "\n"
    )
  ], "\n\n")
}

/** A module's page: frontmatter on the site, its description and imports, the reasons of an error, then categories. */
export const renderModulePage = (module: ReferenceModule, context: RenderContext): string => {
  const { flavor } = context
  const categories = sortCategories(module.sections.map((section) => section.category))
  const meta = Arr.join([
    ...(module.since === undefined ? [] : [`Since ${module.since}.`]),
    ...(module.stability === undefined ? [] : [`Stability: ${module.stability}.`])
  ], " ")
  const header = flavor === "mdx"
    ? `---\ntitle: ${module.name}\ndescription: ${JSON.stringify(metaDescriptionOf(module))}\n---`
    : `# ${module.importPath}`
  const links = flavor === "md"
    ? [
      Arr.join(
        [
          "[API reference](../README.md)",
          ...categories.map((category) =>
            `[${categoryTitle(category)}](#${category.replace(/\s+/gu, "-").toLowerCase()})`
          )
        ],
        " · "
      )
    ]
    : []

  return `${
    Arr.join(
      [
        header,
        prose(module.description, flavor),
        codeBlock(Arr.join(module.imports, "\n")),
        meta,
        ...links,
        reasonsOf(module, context),
        ...categories.map((category) =>
          Arr.join([
            `## ${categoryTitle(category)}`,
            // An error module's own error leads its reasons.
            ...Arr.sortWith(
              module.sections.filter((section) => section.category === category),
              (section) => section.name === module.name ? 0 : 1,
              Order.Number
            ).map((section) => renderSection(section, context, module.effectImportPath !== undefined))
          ], "\n\n")
        )
      ].filter((block) => block !== ""),
      "\n\n"
    )
  }\n`
}

/** A package's index page on the site: its modules with their summaries, grouped as in the sidebar. */
export const renderPackageIndex = (
  pkg: Package,
  description: string,
  modules: ReadonlyArray<ReferenceModule>
): string => {
  const byName = new Map(modules.map((module) => [module.name, module]))
  const groups = moduleGroups(pkg, modules.map((module) => module.name)).map(([title, names]) =>
    Arr.join([
      ...(title === undefined ? [] : [`## ${title}`]),
      Arr.join(
        names.map((name) => {
          const module = byName.get(name)

          return `- [${name}](/docs/reference/${pkg}/${name}): ${prose(module ? summaryOf(module) : "", "mdx")}`
        }),
        "\n"
      )
    ], "\n\n")
  )

  return `${
    Arr.join([
      `---\ntitle: "@ensforge/${pkg}"\ndescription: ${JSON.stringify(description)}\n---`,
      prose(description, "mdx"),
      ...groups
    ], "\n\n")
  }\n`
}

/** A package's `meta.json` for Fumadocs: the index, then the modules under `---Group---` separators. */
export const renderPackageMeta = (pkg: Package, modules: ReadonlyArray<ReferenceModule>): string =>
  `${
    JSON.stringify(
      {
        title: `@ensforge/${pkg}`,
        pages: [
          "index",
          ...moduleGroups(pkg, modules.map((module) => module.name)).flatMap(([title, names]) => [
            ...(title === undefined ? [] : [`---${title}---`]),
            ...names
          ])
        ]
      },
      null,
      2
    )
  }\n`

/** The reference's top `index.mdx` and `meta.json`: one entry per package. */
export const renderTopIndex = (
  descriptions: ReadonlyArray<readonly [Package, string]>
): { readonly index: string; readonly meta: string } => ({
  index: `${
    Arr.join([
      `---\ntitle: API reference\ndescription: "Every public module of ensforge, generated from its TSDoc."\n---`,
      "Every public module of ensforge, generated from its TSDoc. Each page lists a module's APIs by category.",
      Arr.join(
        descriptions.map(([pkg, description]) =>
          `- [@ensforge/${pkg}](/docs/reference/${pkg}): ${prose(description, "mdx")}`
        ),
        "\n"
      )
    ], "\n\n")
  }\n`,
  meta: `${
    JSON.stringify(
      // `root` makes it a sidebar root of its own, so the package picker leaves it out.
      { title: "API reference", root: true, icon: "reference", pages: ["index", ...descriptions.map(([pkg]) => pkg)] },
      null,
      2
    )
  }\n`
})

/** `ai-docs/reference/README.md`: every module of every package, linked relative to the README. */
export const renderReadme = (modules: ReadonlyArray<ReferenceModule>): string => {
  const sections = Arr.dedupe(modules.map((module) => module.pkg)).map((pkg) => {
    const names = modules.filter((module) => module.pkg === pkg)
    const byName = new Map(names.map((module) => [module.name, module]))
    const ordered = moduleGroups(pkg, names.map((module) => module.name)).flatMap(([, group]) => group)

    return Arr.join([
      `## @ensforge/${pkg}`,
      Arr.join(
        ordered.flatMap((name) => {
          const module = byName.get(name)
          if (module === undefined) return []
          const stability = module.stability === undefined ? "" : ` Stability: ${module.stability}.`

          return [`- [\`${module.importPath}\`](${pkg}/${name}.md): ${summaryOf(module)}${stability}`]
        }),
        "\n"
      )
    ], "\n\n")
  })

  return `${
    Arr.join([
      "# API reference",
      "Look up a module by its import path. Each page lists the module's APIs by category. An sdk module's page covers its Promise API and its Effect API (`@ensforge/sdk/effect/<Module>`).",
      "For guides and examples, see the [ensforge AI docs](../README.md).",
      "This reference is generated from TSDoc. Regenerate it with `pnpm docs:reference`.",
      ...sections
    ], "\n\n")
  }\n`
}
