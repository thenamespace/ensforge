import { createHash } from "node:crypto"

import { Array as Arr, Effect, FileSystem, Order, Path, Schema } from "effect"

import { SetupError } from "../errors.ts"

const Release = Schema.Struct({
  kind: Schema.String,
  name: Schema.String,
  version: Schema.String,
  tarball: Schema.optionalKey(Schema.Struct({ path: Schema.String, integrity: Schema.String }))
})

// The `publish-plan.json` that `changeset pack --out-dir` writes beside the tarballs.
const PublishPlan = Schema.Struct({
  version: Schema.Literal(1),
  plan: Schema.Array(Schema.Array(Release))
})

/** A package the publish plan publishes, with its tarball (relative to the pack dir) and the plan's integrity. */
export interface PackedRelease {
  readonly name: string
  readonly version: string
  readonly tarball: string
  readonly integrity: string
}

/** `<algorithm>-<base64>` of `bytes`, the format of npm's and Changesets' integrity fields. */
export const integrityOf = (algorithm: "sha256" | "sha512", bytes: Uint8Array): string =>
  `${algorithm}-${createHash(algorithm).update(bytes).digest("base64")}`

/**
 * Compares the plan with the packages the repository publishes and the tarballs on disk (`sha256` integrity by
 * tarball path): every publishable package is released once, nothing else is, and each tarball matches the plan.
 */
export const planProblems = (
  releases: ReadonlyArray<PackedRelease>,
  publishable: ReadonlyArray<string>,
  integrities: ReadonlyMap<string, string | undefined>
): Array<string> => {
  const problems: Array<string> = []
  for (const name of publishable) {
    const count = Arr.filter(releases, (release) => release.name === name).length
    if (count === 0) problems.push(`${name}: not in the publish plan`)
    if (count > 1) problems.push(`${name}: released ${count} times`)
  }

  for (const release of releases) {
    const id = `${release.name}@${release.version}`
    if (!publishable.includes(release.name)) problems.push(`${id}: not a publishable package`)

    const actual = integrities.get(release.tarball)
    if (actual === undefined) problems.push(`${id}: ${release.tarball} is missing`)
    else if (actual !== release.integrity) {
      problems.push(`${id}: ${release.tarball} is ${actual}, the plan says ${release.integrity}`)
    }
  }

  return problems
}

/** Reads a pack dir's publish plan: its publish releases, the plan's own problems and each tarball's integrity. */
export const readPackDir = Effect.fn("readPackDir")(function*(packDir: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const planFile = path.join(packDir, "publish-plan.json")

  const plan = yield* fs.readFileString(planFile).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(PublishPlan))),
    Effect.mapError((cause) => SetupError.make({ message: `${planFile}: ${String(cause)}` }))
  )

  const releases: Array<PackedRelease> = []
  const problems: Array<string> = []
  for (const release of plan.plan.flat()) {
    if (release.kind !== "publish") continue
    if (release.tarball === undefined) {
      problems.push(`${release.name}@${release.version}: no tarball in the publish plan`)
      continue
    }

    releases.push({
      name: release.name,
      version: release.version,
      tarball: release.tarball.path,
      integrity: release.tarball.integrity
    })
  }

  const integrities = new Map<string, string | undefined>()
  for (const release of releases) {
    const file = path.join(packDir, release.tarball)
    const bytes = (yield* fs.exists(file).pipe(Effect.orDie)) ? yield* fs.readFile(file).pipe(Effect.orDie) : undefined
    integrities.set(release.tarball, bytes === undefined ? undefined : integrityOf("sha256", bytes))
  }

  return { releases, problems, integrities }
})

/** `sha256` of every file under `dir` but `except`, keyed by relative path: proves a check left the archives alone. */
export const checksums = Effect.fn("checksums")(function*(dir: string, except: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const sums = new Map<string, string>()
  for (const file of Arr.sort(yield* fs.readDirectory(dir, { recursive: true }), Order.String)) {
    if (file === except) continue

    const full = path.join(dir, file)
    if ((yield* fs.stat(full)).type !== "File") continue
    sums.set(file, integrityOf("sha256", yield* fs.readFile(full)))
  }

  return sums
}, Effect.orDie)
