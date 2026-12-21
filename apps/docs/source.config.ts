import { remarkMdxMermaid } from "fumadocs-core/mdx-plugins"
import { defineConfig } from "fumadocs-mdx/config"

import { ensforgeDarkHighlights, ensforgeLightHighlights } from "./src/lib/code-themes.ts"
import { remarkExample } from "./src/lib/mdx/remark-example.ts"

export default defineConfig({
  mdxOptions: {
    // One package manager choice for every install block on the site.
    remarkNpmOptions: { persist: { id: "package-manager" } },
    // <Example file="…" /> becomes the code of `ai-docs/src/<file>`; ```mermaid blocks render as diagrams
    // (<Mermaid chart="..." />).
    remarkPlugins: [remarkExample, remarkMdxMermaid],
    rehypeCodeOptions: {
      themes: {
        light: ensforgeLightHighlights,
        dark: ensforgeDarkHighlights
      }
    }
  }
})
