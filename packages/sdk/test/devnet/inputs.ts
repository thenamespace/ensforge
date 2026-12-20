import type { SetupModule } from "devnet/effect"
import { relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL(".", import.meta.url))

/**
 * The source files a setup module runs, as cache inputs: each URL is a file, or a directory (ending in `/`) whose
 * TypeScript files devnet lists again on every run. Editing, adding or removing any of them rebuilds the module's
 * layer and the layers after it, so a module lists its own folder and every shared file it calls.
 *
 * @internal
 */
export const sourceInputs = (...urls: ReadonlyArray<URL>): { readonly [input: string]: SetupModule.Input } =>
  Object.fromEntries(urls.map((url) => {
    const path = fileURLToPath(url)

    return [relative(root, path), url.pathname.endsWith("/") ? { directory: path, include: ["**/*.ts"] } : { path }]
  }))
