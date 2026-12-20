import * as Arr from "effect/Array"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import * as ChildProcess from "effect/process/ChildProcess"
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import * as Str from "effect/String"
import { keccak256, toHex } from "viem"

import { rewriteManifests } from "./manifests.ts"

/**
 * bigname's source, built locally with the devnet's manifest profile (`Dockerfile`): release images only run the
 * profiles compiled into them.
 *
 * @internal
 */
export const bignameSource = {
  repository: "https://github.com/ensdomains/bigname.git",
  tag: "v0.15.0",
  commit: "fad5c8e7811f3c1ed306dee5edb13c5a7080c205"
} as const

/**
 * The Postgres bigname's own CI runs, pinned by digest.
 *
 * @internal
 */
export const postgresImage =
  "docker.io/library/postgres:16.16-alpine3.24@sha256:39c81b2e7ff2cfdfbe6397eb75bffe03963fe596e17cfe73c0836fc6a8a79ca3"

/**
 * Where the profile sits in the image, under the prefix bigname's build accepts for an extra profile.
 *
 * @internal
 */
export const profileRoot = "/app/manifests/.bigname-e2e-runtime-profile-devnet"

/**
 * The image could not be built: a git or docker command failed, or the cached checkout is not the pinned commit.
 *
 * @internal
 */
export class ImageError extends Schema.TaggedError<ImageError, { readonly brand: unique symbol }>()("ImageError", {
  message: Schema.String
}) {}

/** Runs `command`, failing with its output when it cannot start or exits non-zero. */
const run = Effect.fnUntraced(function*(command: string, args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const line = Arr.join([command, ...args], " ")
  const failed = (output: string) => ImageError.make({ message: `${line} failed:\n${output}` })

  const handle = yield* spawner.spawn(ChildProcess.make(command, [...args])).pipe(
    Effect.mapError((cause) => failed(String(cause)))
  )
  const output = yield* handle.all.pipe(
    Stream.decodeText(),
    Stream.mkString,
    Effect.mapError((cause) => failed(String(cause)))
  )
  const exitCode = yield* handle.exitCode.pipe(Effect.mapError((cause) => failed(String(cause))))
  if (exitCode !== ChildProcessSpawner.ExitCode(0)) return yield* failed(Str.slice(output, -4000))

  return output
}, Effect.scoped)

/**
 * A bigname image for the devnet's contracts (`roles`, from `devnetRoles`): built from the pinned source with the
 * profile compiled in, and tagged by a fingerprint of the profile and this recipe, so a later run reuses it. The source
 * is cloned once into `.cache/bigname-<tag>`. A cold build compiles bigname (about 15 minutes on a laptop, 30 on a CI
 * runner); a new profile recompiles only the crates that hash it.
 *
 * @internal
 */
export const bignameImage = Effect.fnUntraced(function*(roles: Readonly<Record<string, `0x${string}`>>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  // `import.meta.dirname`, not a `new URL(…, import.meta.url)`: React's services project runs this in jsdom, whose
  // client transform rewrites such URLs of a test's own modules into served ones.
  const root = path.resolve(import.meta.dirname, "../../../../..")
  const dockerfile = path.join(root, "packages/sdk/test/services/bigname/Dockerfile")
  const checkout = path.join(root, ".cache", `bigname-${bignameSource.tag}`)

  if (!(yield* fs.exists(path.join(checkout, "Cargo.toml")))) {
    yield* fs.remove(checkout, { recursive: true, force: true })
    yield* run("git", [
      "clone",
      "--quiet",
      "--depth",
      "1",
      "--branch",
      bignameSource.tag,
      bignameSource.repository,
      checkout
    ])
  }
  const head = Str.trim(yield* run("git", ["-C", checkout, "rev-parse", "HEAD"]))
  if (head !== bignameSource.commit) {
    return yield* ImageError.make({
      message: `${checkout} is at ${head}, not bigname ${bignameSource.tag} (${bignameSource.commit}); delete it`
    })
  }

  const mainnet = path.join(checkout, "manifests", "mainnet", "ethereum", "ens")
  const manifests = new Map<string, string>()
  for (const family of yield* fs.readDirectory(mainnet)) {
    for (const file of yield* fs.readDirectory(path.join(mainnet, family))) {
      manifests.set(`${family}/${file}`, yield* fs.readFileString(path.join(mainnet, family, file)))
    }
  }
  const profile = Arr.sort(
    Array.from(rewriteManifests(manifests, roles)),
    Order.mapInput(Str.Order, ([file]: readonly [string, string]) => file)
  )

  // The image changes with the profile, the recipe or the pin.
  const recipe = yield* fs.readFileString(dockerfile)
  const fingerprint = Str.slice(
    keccak256(toHex(Arr.join([bignameSource.commit, recipe, ...profile.flat()], "\0"))),
    2,
    14
  )
  const tag = `ensforge-bigname:${bignameSource.tag}-${fingerprint}`

  const present = yield* run("docker", ["image", "inspect", "--format", "{{.Id}}", tag]).pipe(
    Effect.as(true),
    Effect.catchTag("ImageError", () => Effect.succeed(false))
  )
  if (present) return tag

  const target = path.join(checkout, "manifests", path.basename(profileRoot))
  yield* fs.remove(target, { recursive: true, force: true })
  for (const [manifest, text] of profile) {
    const file = path.join(target, "ethereum", "ens", manifest)
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, text)
  }

  // The build prints nothing until it ends; say why a cold run looks idle.
  yield* Console.log(`building ${tag}: a cold build compiles bigname, up to 30 minutes`)
  yield* run("docker", [
    "build",
    "--file",
    dockerfile,
    "--build-arg",
    `BIGNAME_BUILD_SHA=${bignameSource.commit}`,
    "--tag",
    tag,
    checkout
  ])

  return tag
})
