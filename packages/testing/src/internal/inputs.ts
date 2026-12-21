import type { SetupModule } from "devnet/effect"
import { relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL(".", import.meta.url))

// Published, the modules run from `dist` as JavaScript, while the URLs the modules list name their `.ts` sources.
const compiled = import.meta.url.endsWith(".js")

/**
 * The source files a setup module runs, as cache inputs: each URL is a file, or a directory (ending in `/`) whose
 * modules devnet lists again on every run. Editing, adding or removing any of them rebuilds the module's layer and the
 * layers after it, so a module lists its own folder and every shared file it calls.
 */
export const sourceInputs = (...urls: ReadonlyArray<URL>): { readonly [input: string]: SetupModule.Input } =>
  Object.fromEntries(urls.map((url) => {
    const path = fileURLToPath(url)

    if (url.pathname.endsWith("/")) {
      return [relative(root, path), { directory: path, include: [compiled ? "**/*.js" : "**/*.ts"] }]
    }
    const file = compiled ? path.replace(/\.ts$/u, ".js") : path

    return [relative(root, file), { path: file }]
  }))
