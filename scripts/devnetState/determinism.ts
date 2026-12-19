import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Path from "effect/Path"

/** The files, by path relative to the two directories, that only one holds or that hold different bytes. */
export const differingFiles = Effect.fn("devnetState.differingFiles")(function*(a: string, b: string) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const filesOf = (dir: string) =>
    fs.readDirectory(dir, { recursive: true }).pipe(
      Effect.flatMap((entries) =>
        Effect.filter(
          entries,
          (entry) => fs.stat(path.join(dir, entry)).pipe(Effect.map(({ type }) => type === "File"))
        )
      ),
      Effect.map((files) => new Set(files))
    )

  const left = yield* filesOf(a)
  const right = yield* filesOf(b)
  const differing: Array<string> = []

  for (const file of Array.from(new Set([...left, ...right])).sort()) {
    if (!left.has(file) || !right.has(file)) {
      differing.push(file)
      continue
    }

    const x = yield* fs.readFile(path.join(a, file))
    const y = yield* fs.readFile(path.join(b, file))
    if (x.length !== y.length || x.some((byte, index) => byte !== y[index])) differing.push(file)
  }

  return differing
})
