import { Array as Arr, Effect, FileSystem, Formatter, Path, Record as Rec, Schema, String as Str } from "effect"

import { SetupError } from "../errors.ts"
import { Tools } from "../services/Tools.ts"

const InstalledManifest = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    exports: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    optionalDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    peerDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String))
  })
)

/** Reads an installed or packed `package.json`. */
export const readInstalledManifest = Effect.fn("readInstalledManifest")(function*(file: string) {
  const fs = yield* FileSystem.FileSystem

  return yield* fs.readFileString(file).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(InstalledManifest)),
    Effect.mapError((cause) => SetupError.make({ message: `${file}: ${String(cause)}` }))
  )
})

/**
 * The manifests of a throwaway app that installs the released packages (`packages`: name to a version or a `file:`
 * tarball), overridden everywhere so the packages' dependencies on each other resolve to the same release, and every
 * peer the packages declare, optional ones included, so each entry can be imported. React's types ship apart from
 * React, and the react package's declarations need them.
 */
export const consumerManifests = (
  packages: Readonly<Record<string, string>>,
  peers: Readonly<Record<string, string>>
): { readonly packageJson: string; readonly workspace: string } => {
  const dependencies = Rec.filter(peers, (_, name) => !(name in packages))
  if (peers.react !== undefined) dependencies["@types/react"] = peers.react

  return {
    packageJson: Formatter.formatJson(
      {
        name: "ensforge-release-consumer",
        private: true,
        type: "module",
        dependencies: { ...dependencies, ...packages }
      },
      { space: 2 }
    ),
    // Block-style YAML with JSON scalars: pnpm edits the file in place during install, which flow style prevents.
    workspace: Arr.join(
      [
        // A smoke check installs versions published minutes ago, which a release age would refuse.
        "minimumReleaseAge: 0",
        // Dependencies' install scripts are denied, as a consumer's `allowBuilds` would; the packages must work
        // without them.
        "strictDepBuilds: false",
        "overrides:",
        ...Arr.map(
          Rec.toEntries(packages),
          ([name, spec]) => `  ${Formatter.formatJson(name)}: ${Formatter.formatJson(spec)}`
        ),
        ""
      ],
      "\n"
    )
  }
}

/** Writes a consumer app into `dir` and installs it with pnpm. */
export const installConsumer = Effect.fn("installConsumer")(
  function*(dir: string, manifests: { readonly packageJson: string; readonly workspace: string }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools

    yield* fs.writeFileString(path.join(dir, "package.json"), manifests.packageJson)
    yield* fs.writeFileString(path.join(dir, "pnpm-workspace.yaml"), manifests.workspace)

    // No lockfile exists, and pnpm defaults to a frozen one in CI.
    yield* tools.run("pnpm", ["install", "--no-frozen-lockfile", "--prefer-offline"], { cwd: dir })
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)

const isNullExport = (exports: Readonly<Record<string, unknown>>, subpath: string) =>
  Arr.some(Rec.toEntries(exports), ([key, target]) => {
    if (target !== null) return false
    if (!Str.includes("*")(key)) return key === subpath

    const [prefix, suffix] = key.split("*")
    return subpath.startsWith(prefix!) && subpath.endsWith(suffix!)
  })

/**
 * Import specifiers of a package's published JavaScript exports, without `./package.json`. A pattern export
 * (`"./*": "./dist/*.js"`) expands to every file of the installed package (`files`, relative to its root) that the
 * pattern's target matches, minus the subpaths an export maps to `null`.
 */
export const publicEntries = (
  name: string,
  exports: Readonly<Record<string, unknown>>,
  files: ReadonlyArray<string>
): Array<string> => {
  const subpaths: Array<string> = []
  for (const [key, target] of Rec.toEntries(exports)) {
    if (key === "./package.json" || typeof target !== "string" || !/\.[cm]?js$/.test(target)) continue
    if (!Str.includes("*")(key)) {
      subpaths.push(key)
      continue
    }

    const [targetPrefix, targetSuffix] = target.replace(/^\.\//, "").split("*")
    const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const pattern = new RegExp(`^${escape(targetPrefix!)}(.+)${escape(targetSuffix!)}$`)
    for (const file of files) {
      const match = file.match(pattern)
      if (match !== null) subpaths.push(key.replace("*", match[1]!))
    }
  }

  return Arr.map(
    Arr.dedupe(Arr.filter(subpaths, (subpath) => !isNullExport(exports, subpath))),
    (subpath) => (subpath === "." ? name : `${name}/${Str.slice(2)(subpath)}`)
  )
}

/** The public entries of each installed package of the consumer in `dir`, sorted. */
export const consumerEntries = Effect.fn("consumerEntries")(
  function*(dir: string, names: ReadonlyArray<string>) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    const specifiers: Array<string> = []
    for (const name of names) {
      const installed = path.join(dir, "node_modules", name)
      const manifest = yield* readInstalledManifest(path.join(installed, "package.json"))
      const files = Arr.map(
        yield* fs.readDirectory(installed, { recursive: true }),
        (file) => file.replaceAll("\\", "/")
      )
      specifiers.push(...publicEntries(name, manifest.exports ?? {}, files))
    }

    return Arr.sort(specifiers, Str.Order)
  },
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) }))
)

/**
 * A module importing every entry, run by Node as `.mjs`. An entry that exports nothing fails the run, unless its file
 * is what TypeScript emits for a module of types only (`export {};`), whose exports exist only in its declarations.
 */
export const entriesModule = (specifiers: ReadonlyArray<string>): string =>
  Arr.join(
    [
      `import { readFileSync } from "node:fs";`,
      `import { fileURLToPath } from "node:url";`,
      ...Arr.map(specifiers, (specifier, index) => `import * as entry${index} from "${specifier}";`),
      "",
      `const entries = { ${
        Arr.join(Arr.map(specifiers, (specifier, index) => `"${specifier}": entry${index}`), ", ")
      } };`,
      "const typeOnly = (specifier) => /^export \\{\\};\\s*(\\/\\/# sourceMappingURL=\\S+\\s*)?$/.test(readFileSync(fileURLToPath(import.meta.resolve(specifier)), \"utf8\"));",
      "const empty = Object.entries(entries).filter(([name, entry]) => Object.keys(entry).length === 0 && !typeOnly(name));",
      "if (empty.length > 0) throw new Error(\"no exports: \" + empty.map(([name]) => name).join(\", \"));",
      ""
    ],
    "\n"
  )
