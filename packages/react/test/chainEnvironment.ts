import type { Environment } from "vitest/runtime"
import { builtinEnvironments } from "vitest/runtime"

// jsdom with server transforms. Vite's client transform rewrites `new URL("…", import.meta.url)` into a served asset
// URL, which breaks the sdk's devnet declaration that the chain tests import (it reads its own files by those URLs).
export default { ...builtinEnvironments.jsdom, name: "jsdom", viteEnvironment: "ssr" } satisfies Environment
