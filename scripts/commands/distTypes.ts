import { Array as Arr, Console, Effect, FileSystem, Formatter, Path } from "effect"
import { Command } from "effect/cli"
import { globSync } from "glob"

import { SetupError } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"
import { Tools } from "../services/Tools.ts"

/**
 * Type-checks every built declaration file with `skipLibCheck: false`, as a consumer's compiler does:
 * a broken public type fails here, not in a user's project. Run after `pnpm build`. Private packages are skipped:
 * no consumer compiles them, and their dependencies' own typings (framer-motion's, under `ui`) need not pass.
 */
const run = Effect.fn("distTypes")(
  function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const root = process.cwd()

    const packages = yield* publishablePackages(root)
    const published = Arr.map(packages, (pkg) => pkg.dir)
    const declarations = published.flatMap((folder) => globSync("dist/**/*.d.ts", { cwd: folder, absolute: true }))
    const unbuilt = published.filter(
      (folder) => !declarations.some((file) => file.startsWith(path.join(folder, "dist") + path.sep))
    )
    if (unbuilt.length > 0) {
      return yield* SetupError.make({
        message: `${
          unbuilt.map((folder) => path.relative(root, folder)).join(", ")
        }: no declarations; run \`pnpm build\``
      })
    }

    const dir = yield* fs.makeTempDirectoryScoped({ prefix: "dist-types-" })
    const tsconfig = path.join(dir, "tsconfig.json")
    yield* fs.writeFileString(
      tsconfig,
      Formatter.formatJson({
        compilerOptions: {
          strict: true,
          noEmit: true,
          target: "ES2022",
          module: "NodeNext",
          moduleResolution: "NodeNext",
          skipLibCheck: false,
          types: ["node"],
          typeRoots: [path.join(root, "node_modules", "@types")],
          // A package's declarations import the others as consumers get them, from their published build: in the
          // workspace their exports point at source.
          paths: Object.fromEntries(packages.flatMap((pkg) => [
            [pkg.name, [path.join(pkg.dir, "dist", "index.d.ts")]],
            [`${pkg.name}/*`, [path.join(pkg.dir, "dist", "*.d.ts")]]
          ]))
        },
        files: declarations
      })
    )
    yield* tools.run("pnpm", ["exec", "tsc", "-p", tsconfig], { cwd: root })
    yield* Console.log(`dist-types: ok (${declarations.length} declaration files)`)
  },
  Effect.scoped,
  Effect.catchTags({
    PlatformError: (cause) => SetupError.make({ message: String(cause) }),
    SchemaError: (cause) => SetupError.make({ message: String(cause) })
  })
)

export const distTypes = Command.make("dist-types").pipe(
  Command.withDescription("Type-check the built declarations as a consumer would"),
  Command.withHandler(() => run())
)
