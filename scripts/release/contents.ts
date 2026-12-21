import { Array as Arr, Record as Rec, String as Str } from "effect"

/** The AI docs each package's build copies in (`copy-ai-docs`): the guide index and the guides it links to. */
export const aiDocs = ["AGENTS.md", "CLAUDE.md", "ai-docs/README.md", "ai-docs/src/index.md"]

// npm adds README.md and LICENSE from the package folder; CHANGELOG.md and the AI docs come from `files`.
const requiredFiles = ["package.json", "README.md", "LICENSE", "CHANGELOG.md", ...aiDocs]

// Secrets, build caches, dependencies and tests never reach the registry.
const forbidden = /(^|\/)(\.env[^/]*|[^/]*\.tsbuildinfo|node_modules|tests?|__tests__|[^/]*\.test\.[cm]?[jt]sx?)(\/|$)/

/**
 * Problems with the files of one packed package (paths relative to the package root, with `/`): a required file is
 * missing, a forbidden one is shipped, a source map names a source the package does not contain (debuggers and
 * go-to-definition would point nowhere), or a dependency kept a pnpm-only `workspace:` or `catalog:` range that npm
 * cannot install.
 */
export const contentProblems = (
  name: string,
  files: ReadonlyArray<string>,
  mapSources: ReadonlyMap<string, ReadonlyArray<string>>,
  dependencies: Readonly<Record<string, string>>
): Array<string> => {
  const shipped = new Set(files)
  const problems = Arr.map(
    Arr.filter(requiredFiles, (file) => !shipped.has(file)),
    (file) => `${name}: ${file} is missing`
  )

  for (const file of Arr.filter(files, (file) => forbidden.test(file))) {
    problems.push(`${name}: ${file} must not be published`)
  }

  for (const [map, sources] of mapSources) {
    for (const source of sources) {
      // A map's `sources` are relative to the map's folder.
      const parts = Arr.dropRight(Str.split(map, "/"), 1)
      for (const part of Str.split(source, "/")) {
        if (part === "..") parts.pop()
        else if (part !== "." && part !== "") parts.push(part)
      }
      if (!shipped.has(Arr.join(parts, "/"))) problems.push(`${name}: ${map} names ${source}, which is not shipped`)
    }
  }

  for (const [dependency, range] of Rec.toEntries(dependencies)) {
    if (Str.startsWith("workspace:")(range) || Str.startsWith("catalog:")(range)) {
      problems.push(`${name}: ${dependency}@${range} cannot be installed from npm`)
    }
  }

  return problems
}
