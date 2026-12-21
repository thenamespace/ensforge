import { Array as Arr, Console, Effect, FileSystem, Option, Path, Record as Rec, Schedule, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import { HttpClient, HttpClientResponse } from "effect/http"

import { CheckFailed, SetupError } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"
import {
  consumerEntries,
  consumerManifests,
  entriesModule,
  installConsumer,
  readInstalledManifest
} from "../release/consumer.ts"
import { planProblems, readPackDir } from "../release/packDir.ts"
import { Attestations, provenanceProblems } from "../release/provenance.ts"
import { smokeCalls, smokeModule } from "../release/smokeCalls.ts"
import { Tools } from "../services/Tools.ts"

const PublishedDist = Schema.fromJsonString(
  Schema.Struct({
    integrity: Schema.String,
    attestations: Schema.optionalKey(Schema.Struct({ url: Schema.String }))
  })
)

const RepositoryManifest = Schema.fromJsonString(Schema.Struct({ repository: Schema.Struct({ url: Schema.String }) }))

/**
 * Installs the released packages into a throwaway app, from a pack dir's tarballs or from npm, imports every public
 * entry in the running Node, and makes one Promise API call per package. With `provenance` (npm only), each version
 * must carry an SLSA provenance attestation for its tarball from this repository's release workflow. Never publishes
 * anything.
 */
const run = Effect.fn("releaseSmoke")(
  function*(options: {
    readonly packDir: Option.Option<string>
    readonly fromNpm: Option.Option<string>
    readonly provenance: boolean
  }) {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tools = yield* Tools
    const http = yield* HttpClient.HttpClient

    if (Option.isSome(options.packDir) === Option.isSome(options.fromNpm)) {
      return yield* SetupError.make({ message: "pass exactly one of --pack-dir and --from-npm" })
    }
    if (options.provenance && Option.isNone(options.fromNpm)) {
      return yield* SetupError.make({ message: "--provenance needs --from-npm: only published versions have it" })
    }

    const packages = yield* publishablePackages(process.cwd())
    const names = Arr.map(packages, (pkg) => pkg.name)
    const uncalled = Arr.filter(names, (name) => smokeCalls[name] === undefined)
    if (uncalled.length > 0) {
      return yield* CheckFailed.make({
        check: "release-smoke",
        problems: Arr.map(uncalled, (name) => `${name}: no smoke call in scripts/release/smokeCalls.ts`)
      })
    }

    const consumer = yield* fs.makeTempDirectoryScoped({ prefix: "ensforge-release-smoke-" })
    const problems: Array<string> = []
    const specs: Record<string, string> = {}

    if (Option.isSome(options.packDir)) {
      const packDir = path.resolve(options.packDir.value)
      const { releases, problems: readProblems, integrities } = yield* readPackDir(packDir)
      problems.push(...readProblems, ...planProblems(releases, names, integrities))
      if (problems.length > 0) return yield* CheckFailed.make({ check: "release-smoke", problems })

      yield* fs.makeDirectory(path.join(consumer, "tarballs"))
      for (const release of releases) {
        const tarball = path.join(consumer, "tarballs", path.basename(release.tarball))
        yield* fs.copyFile(path.join(packDir, release.tarball), tarball)
        specs[release.name] = `file:${tarball}`
      }
    }

    if (Option.isSome(options.fromNpm)) {
      const version = options.fromNpm.value
      for (const pkg of packages) {
        const id = `${pkg.name}@${version}`
        // npm serves a new version a little after the publish: retry for about five minutes before failing.
        const dist = yield* tools.run("npm", ["view", id, "dist", "--json"]).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(PublishedDist)),
          Effect.retry({ schedule: Schedule.spaced("15 seconds"), times: 20 })
        )
        specs[pkg.name] = version

        if (!options.provenance) continue
        if (dist.attestations === undefined) {
          problems.push(`${id}: published without attestations`)
          continue
        }

        const attestations = yield* http.get(dist.attestations.url).pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap((response) => response.json),
          Effect.flatMap(Schema.decodeUnknownEffect(Attestations)),
          Effect.retry({ schedule: Schedule.exponential("2 seconds"), times: 3 }),
          Effect.mapError((cause) => SetupError.make({ message: `${dist.attestations!.url}: ${String(cause)}` }))
        )
        const manifest = yield* fs.readFileString(path.join(pkg.dir, "package.json")).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(RepositoryManifest))
        )
        problems.push(
          ...provenanceProblems(
            attestations,
            {
              name: pkg.name,
              version,
              sha512Hex: Buffer.from(dist.integrity.replace(/^sha512-/, ""), "base64").toString("hex")
            },
            manifest.repository.url.replace(/^git\+/, "").replace(/\.git$/, "")
          )
        )
      }
    }

    const peers: Record<string, string> = {}
    for (const pkg of packages) {
      Object.assign(peers, (yield* readInstalledManifest(path.join(pkg.dir, "package.json"))).peerDependencies)
    }
    yield* installConsumer(consumer, consumerManifests(specs, peers))

    const specifiers = yield* consumerEntries(consumer, names)
    yield* fs.writeFileString(path.join(consumer, "entries.mjs"), entriesModule(specifiers))
    yield* fs.writeFileString(path.join(consumer, "smoke.mjs"), smokeModule(names))
    yield* tools.run(process.execPath, ["entries.mjs"], { cwd: consumer })
    yield* tools.run(process.execPath, ["smoke.mjs"], { cwd: consumer })

    if (problems.length > 0) return yield* CheckFailed.make({ check: "release-smoke", problems })

    yield* Console.log(
      `release-smoke: ok (${Rec.size(specs)} packages, ${specifiers.length} entries, Node ${process.version}${
        options.provenance ? ", provenance" : ""
      })`
    )
  },
  Effect.scoped,
  Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) })),
  Effect.catchTag("SchemaError", (cause) => SetupError.make({ message: String(cause) }))
)

export const releaseSmoke = Command.make(
  "smoke",
  {
    packDir: Flag.Directory("pack-dir", { mustExist: true }).pipe(
      Flag.optional,
      Flag.withDescription("Install the tarballs `changeset pack --out-dir` wrote")
    ),
    fromNpm: Flag.String("from-npm").pipe(
      Flag.optional,
      Flag.withDescription("Install this version of every publishable package from npm")
    ),
    provenance: Flag.Boolean("provenance").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Also require npm provenance from this repository's release workflow (with --from-npm)")
    )
  },
  run
).pipe(Command.withDescription("Install the released packages, import every public entry and call each package once"))
