import { readdirSync, statSync } from "node:fs"
import { relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL(".", import.meta.url))

/**
 * The source files a setup module runs, as cache inputs: each URL is a file, or a directory whose files are all
 * taken. Editing any of them rebuilds the module's layer and the layers after it, so a module lists its own folder
 * and every shared file it calls.
 *
 * @internal
 */
export const sourceInputs = (...urls: ReadonlyArray<URL>): { readonly [file: string]: { readonly path: string } } => {
  const files = urls.flatMap((url) => {
    const path = fileURLToPath(url)

    return statSync(path).isDirectory()
      ? readdirSync(path, { recursive: true, encoding: "utf8" })
        .map((file) => `${path}/${file}`)
        .filter((file) => statSync(file).isFile())
      : [path]
  })

  return Object.fromEntries(files.sort().map((file) => [relative(root, file), { path: file }]))
}
