import {
  Array as Arr,
  Console,
  DateTime,
  Effect,
  FileSystem,
  Formatter,
  Path,
  Record as Rec,
  Schema,
  String as Str
} from "effect"
import { Command, Flag } from "effect/cli"

import { CheckFailed, SetupError, type ToolFailed } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"
import {
  consumerEntries,
  consumerManifests,
  entriesModule,
  installConsumer,
  readInstalledManifest
} from "../release/consumer.ts"
import { contentProblems } from "../release/contents.ts"
import { checksums, integrityOf, planProblems, readPackDir } from "../release/packDir.ts"
import { Tools } from "../services/Tools.ts"

const SourceMap = Schema.fromJsonString(Schema.Struct({ sources: Schema.Array(Schema.String) }))

// The two resolutions consumers compile with: Node's own, and a bundler's.
const resolutions = {
  nodenext: { module: "nodenext", moduleResolution: "nodenext" },
  bundler: { module: "esnext", moduleResolution: "bundler" }
}

const fail = (problems: ReadonlyArray<string>) =>
  problems.length === 0 ? Effect.void : Effect.fail(CheckFailed.make({ check: "release-check", problems }))

/**
 * Verifies a `changeset pack` directory before it is published: the plan releases every publishable package with a
 * tarball matching its integrity; publint and attw pass on each tarball; each tarball ships its readme, license,
 * changelog and AI docs, nothing forbidden, the sources its maps name and no pnpm-only ranges; a throwaway app
 * installs the tarballs, imports every public entry in Node and type-checks them with `nodenext` and `bundler`
 * resolution. Writes `<pack-dir>/verification.json` and never changes the plan or the archives.
 */
const run = Effect.fn("releaseCheck")(
  function*(packDirArgument: string) {
    const tools = yield* Tools
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = process.cwd()
    const packDir = path.resolve(packDirArgument)
    const reportFile = path.join(packDir, "verification.json")

    const before = yield* checksums(packDir, "verification.json")
    const { releases, problems: readProblems, integrities } = yield* readPackDir(packDir)
    const packages = yield* publishablePackages(root)

    const checks: Array<{ readonly name: string; readonly problems: ReadonlyArray<string> }> = []
    const step = <R>(name: string, check: Effect.Effect<unknown, CheckFailed | ToolFailed | SetupError, R>) =>
      check.pipe(
        Effect.as<ReadonlyArray<string>>([]),
        Effect.catchTags({
          CheckFailed: (failed) => Effect.succeed(failed.problems),
          ToolFailed: (failed) => Effect.succeed([`${failed.tool}:`, Str.trim(failed.output)]),
          SetupError: (failed) => Effect.succeed([failed.message])
        }),
        Effect.tap((problems) => Effect.sync(() => checks.push({ name, problems }))),
        Effect.map((problems) => problems.length === 0)
      )

    const planOk = yield* step(
      "plan",
      fail([...readProblems, ...planProblems(releases, Arr.map(packages, (pkg) => pkg.name), integrities)])
    )

    if (planOk) {
      const consumer = yield* fs.makeTempDirectoryScoped({ prefix: "ensforge-release-check-" })
      const tarballOf = (release: { readonly tarball: string }) =>
        path.join(consumer, "tarballs", path.basename(release.tarball))
      yield* fs.makeDirectory(path.join(consumer, "tarballs"))
      for (const release of releases) yield* fs.copyFile(path.join(packDir, release.tarball), tarballOf(release))

      for (const release of releases) {
        yield* step(
          `publint ${release.name}`,
          tools.run("pnpm", ["exec", "publint", "run", tarballOf(release), "--strict"])
        )
        yield* step(
          `attw ${release.name}`,
          tools.run("pnpm", ["exec", "attw", tarballOf(release), "--profile", "esm-only", "--format", "ascii"])
        )
      }

      const peers: Record<string, string> = {}
      for (const pkg of packages) {
        Object.assign(peers, (yield* readInstalledManifest(path.join(pkg.dir, "package.json"))).peerDependencies)
      }
      const installed = yield* step(
        "consumer install",
        installConsumer(
          consumer,
          consumerManifests(
            Rec.fromEntries(Arr.map(releases, (release) => [release.name, `file:${tarballOf(release)}`])),
            peers
          )
        )
      )

      if (installed) {
        for (const release of releases) {
          const dir = path.join(consumer, "node_modules", release.name)
          // The tarball's listing, not the installed folder: pnpm adds node_modules/.bin there.
          const listing = yield* tools.run("tar", ["-tzf", tarballOf(release)])
          const files = Arr.flatMap(
            Str.split(Str.trim(listing), "\n"),
            (entry) => Str.startsWith("package/")(entry) ? [Str.slice(8)(entry)] : []
          )

          const mapSources = new Map<string, ReadonlyArray<string>>()
          for (const map of Arr.filter(files, Str.endsWith(".map"))) {
            const sourceMap = yield* fs.readFileString(path.join(dir, map)).pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(SourceMap)),
              Effect.mapError((cause) => SetupError.make({ message: `${map}: ${String(cause)}` }))
            )
            mapSources.set(map, sourceMap.sources)
          }

          const manifest = yield* readInstalledManifest(path.join(dir, "package.json"))
          const dependencies = {
            ...manifest.dependencies,
            ...manifest.optionalDependencies,
            ...manifest.peerDependencies
          }
          yield* step(
            `contents ${release.name}`,
            fail(contentProblems(release.name, files, mapSources, dependencies))
          )
        }

        const specifiers = yield* consumerEntries(consumer, Arr.map(releases, (release) => release.name))
        yield* fs.writeFileString(path.join(consumer, "entries.mjs"), entriesModule(specifiers))
        yield* step(
          `consumer imports (${specifiers.length} entries)`,
          tools.run(process.execPath, ["entries.mjs"], { cwd: consumer })
        )

        yield* fs.writeFileString(
          path.join(consumer, "entries.ts"),
          Arr.join(
            [
              ...Arr.map(specifiers, (specifier, index) => `import * as entry${index} from "${specifier}"`),
              `export const entries = [${Arr.join(Arr.map(specifiers, (_, index) => `entry${index}`), ", ")}]`,
              ""
            ],
            "\n"
          )
        )
        for (const [name, resolution] of Rec.toEntries(resolutions)) {
          const config = path.join(consumer, `tsconfig.${name}.json`)
          yield* fs.writeFileString(
            config,
            Formatter.formatJson({
              compilerOptions: {
                ...resolution,
                target: "es2022",
                lib: ["es2022", "dom"],
                types: [],
                strict: true,
                exactOptionalPropertyTypes: true,
                skipLibCheck: false,
                noEmit: true
              },
              files: ["entries.ts"]
            })
          )
          yield* step(
            `consumer types (${name})`,
            tools.run(path.join(root, "node_modules", ".bin", "tsc"), ["-p", config, "--pretty", "false"], {
              cwd: consumer
            })
          )
        }
      }
    }

    const after = yield* checksums(packDir, "verification.json")
    const changed = Arr.filter(
      Arr.dedupe([...before.keys(), ...after.keys()]),
      (file) => before.get(file) !== after.get(file)
    )
    yield* step("pack dir unchanged", fail(Arr.map(changed, (file) => `${file} changed during the check`)))

    const packed = []
    for (const release of releases) {
      const file = path.join(packDir, release.tarball)
      const bytes = (yield* fs.exists(file)) ? yield* fs.readFile(file) : undefined
      packed.push({ ...release, npmIntegrity: bytes === undefined ? null : integrityOf("sha512", bytes) })
    }
    const problems = Arr.flatMap(
      checks,
      (check) => check.problems.length === 0 ? [] : [`[${check.name}]`, ...check.problems]
    )
    const report = Formatter.formatJson(
      {
        ok: problems.length === 0,
        checkedAt: DateTime.formatIso(yield* DateTime.now),
        packages: packed,
        checks: Arr.map(checks, (check) => ({ ...check, ok: check.problems.length === 0 }))
      },
      { space: 2 }
    )
    yield* fs.writeFileString(reportFile, `${report}\n`)

    for (const check of checks) {
      yield* Console.log(`${check.problems.length === 0 ? "ok  " : "FAIL"}  ${check.name}`)
    }
    if (problems.length > 0) return yield* CheckFailed.make({ check: "release-check", problems })

    yield* Console.log(`release-check: ok (${releases.length} packages, ${reportFile})`)
  },
  Effect.scoped,
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) })),
  Effect.catchTag("SchemaError", (cause) => SetupError.make({ message: String(cause) }))
)

export const releaseCheck = Command.make(
  "check",
  {
    packDir: Flag.Directory("pack-dir", { mustExist: true }).pipe(
      Flag.withDescription("The directory `changeset pack --out-dir` wrote")
    )
  },
  ({ packDir }) => run(packDir)
).pipe(Command.withDescription("Verify packed release tarballs before they are published"))
