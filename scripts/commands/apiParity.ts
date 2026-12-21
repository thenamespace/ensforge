import * as Arr from "effect/Array"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import { globSync } from "glob"
import { API, SymbolFlags } from "typescript/sync"

import { CheckFailed, SetupError, ToolFailed } from "../errors.ts"

/** What a module exports under each name: a value (it may also be a type) or only a type. */
export type ModuleExports = ReadonlyMap<string, "value" | "type">

/** A public module of the sdk: what its Promise file (`src/<M>.ts`) and its Effect twin (`src/effect/<M>.ts`) export. */
export interface ModulePair {
  readonly module: string
  readonly promise: ModuleExports | undefined
  readonly effect: ModuleExports | undefined
}

/**
 * The names allowed to differ between the APIs, as `<Module>.<name>` (`*` for every module), each with its reason. An
 * entry that matches no difference is a problem too, so the list only shrinks.
 */
export const allowed: Readonly<Record<string, string>> = {
  "*.SignalOption": "Promise reads take an AbortSignal; Effect reads are interrupted instead",
  "Dns.GatewayOptions": "the DNSSEC reads' parameters with an AbortSignal; Effect reads are interrupted instead",
  "Ensforge.Ensforge": "the client type in the Promise API, the service carrying it (a value) in the Effect API",
  "Ensforge.layer": "a layer providing the Ensforge service exists only in the Effect API",
  "Ensforge.layerViem": "a layer providing the Ensforge service exists only in the Effect API",
  "Wagmi.layer": "a layer providing the Ensforge service exists only in the Effect API",
  "Indexer.Query":
    "a namespace of types, which a type alias cannot re-export; Effect adapters use `Indexer.Indexer.Queries`",
  "HcaExecutor.MakeOptions": "a custom executor's members as Effects; the Promise API types them as `make.Options`",
  "Write.ViaOptions": "a custom route's members as Effects; the Promise API types them as `via.Options`",
  "Write.PrepareOptions": "`via` typed by its Effect errors; the Promise API types the options as `prepare.Options`",
  "Write.SendOptions": "`via` typed by its Effect errors; the Promise API types the options as `send.Options`"
}

/**
 * The differences between the Promise and Effect twins of each module that `allowlist` does not allow, and the
 * entries of `allowlist` no difference needs.
 */
export const parityProblems = (
  pairs: ReadonlyArray<ModulePair>,
  allowlist: Readonly<Record<string, string>>
): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const used = new Set<string>()
  const isAllowed = (module: string, name: string) => {
    const entry = [`${module}.${name}`, `*.${name}`].find((key) => key in allowlist)
    if (entry !== undefined) used.add(entry)

    return entry !== undefined
  }

  for (const { effect, module, promise } of pairs) {
    if (promise === undefined || effect === undefined) {
      problems.push(`${module}: only in the ${promise === undefined ? "Effect" : "Promise"} API`)
      continue
    }

    for (const [name, kind] of promise) {
      const twin = effect.get(name)
      if (twin === kind || isAllowed(module, name)) continue

      problems.push(
        twin === undefined
          ? `${module}.${name}: only in the Promise API`
          : `${module}.${name}: a ${kind} in the Promise API, a ${twin} in the Effect API`
      )
    }
    for (const name of effect.keys()) {
      if (!promise.has(name) && !isAllowed(module, name)) problems.push(`${module}.${name}: only in the Effect API`)
    }
  }

  for (const entry of Object.keys(allowlist)) {
    if (!used.has(entry)) problems.push(`${entry}: allowed to differ, but the APIs agree; remove it from the list`)
  }

  return problems
}

/**
 * What each of `files` exports, as the type checker sees it through `project` (a tsconfig): re-exports followed and
 * every name classified as a value or a type.
 */
export const moduleExports = Effect.fn("apiParity.moduleExports")(
  function*(project: string, files: ReadonlyArray<string>) {
    const path = yield* Path.Path
    const failed = (cause: unknown) => ToolFailed.make({ tool: "typescript/sync", output: String(cause) })

    const api = yield* Effect.acquireRelease(
      Effect.try({ try: () => new API({ cwd: path.dirname(project) }), catch: failed }),
      (api) => Effect.sync(() => api.close())
    )

    const loaded = yield* Effect.try({
      try: () => api.createSnapshot({ openProjects: [project] }).getConfiguredProject(project),
      catch: failed
    })
    if (loaded === undefined) {
      return yield* SetupError.make({ message: `${project}: the type checker loaded no project` })
    }

    const { checker, program } = loaded
    const entries = yield* Effect.forEach(files, (file) =>
      Effect.gen(function*() {
        const source = yield* Effect.try({ try: () => program.getSourceFile(file), catch: failed })
        if (source === undefined) return yield* SetupError.make({ message: `${file} is not part of ${project}` })

        // A file without exports has no module symbol.
        const symbols = yield* Effect.try({
          try: () => {
            const module = checker.getSymbolAtLocation(source)

            return module === undefined ? [] : checker.getExportsOfModule(module)
          },
          catch: failed
        })
        const kinds = yield* Effect.forEach(symbols, (symbol) =>
          Effect.try({
            try: () => {
              const target = (symbol.flags & SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol)

              return [symbol.name, (target.flags & SymbolFlags.Value) === 0 ? "type" : "value"] as const
            },
            catch: failed
          }))

        return [file, new Map<string, "value" | "type">(kinds)] as const
      }))

    return new Map(entries)
  },
  Effect.scoped
)

const run = Effect.fn("apiParity")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const sdk = path.join(process.cwd(), "packages", "sdk")
    const project = path.join(sdk, "tsconfig.json")
    if (!(yield* fs.exists(project))) return yield* SetupError.make({ message: `${project} not found` })

    const promiseFiles = globSync("src/*.ts", { cwd: sdk, ignore: ["src/index.ts"] })
    const effectFiles = globSync("src/effect/*.ts", { cwd: sdk, ignore: ["src/effect/index.ts"] })
    const exports = yield* moduleExports(
      project,
      Arr.map([...promiseFiles, ...effectFiles], (file) => path.join(sdk, file))
    )

    const modules = Arr.sort(
      Arr.dedupe(Arr.map([...promiseFiles, ...effectFiles], (file) => path.basename(file, ".ts"))),
      Order.String
    )
    const problems = parityProblems(
      Arr.map(modules, (module) => ({
        module,
        promise: exports.get(path.join(sdk, "src", `${module}.ts`)),
        effect: exports.get(path.join(sdk, "src", "effect", `${module}.ts`))
      })),
      allowed
    )
    if (problems.length > 0) return yield* CheckFailed.make({ check: "api-parity", problems })

    yield* Console.log(`api-parity: ok, ${modules.length} modules`)
  },
  Effect.catchTags({ PlatformError: (cause) => SetupError.make({ message: String(cause) }) })
)

/** `api-parity`: every public module of `@ensforge/sdk` exports the same names from its Promise and Effect files. */
export const apiParity = Command.make("api-parity").pipe(
  Command.withDescription("Fail when a module of @ensforge/sdk exports different names in its Promise and Effect APIs"),
  Command.withHandler(() => run())
)
