import { llms, loader } from "fumadocs-core/source"

import { blog } from "./content/blog.ts"
import { docs } from "./content/docs.ts"
import { legal } from "./content/legal.ts"
import { reference } from "./content/reference.ts"
import { docsIcon } from "./docs-icons.tsx"
import { docsRoute } from "./shared.ts"
import { absolute } from "./site.ts"

/** The reference, mounted at `reference/`; its generated top `meta.json` makes it a sidebar root of its own. */
const referenceSource = reference.toFumadocsSource({ baseDir: "reference" })

/**
 * Page loaders over the content collections: the page tree, search, Markdown views and sitemap. Server code only;
 * browser code imports the collections from `./content/*`.
 */
export const source = loader(
  { docs: docs.toFumadocsSource(), reference: referenceSource },
  { baseUrl: docsRoute, icon: docsIcon }
)

/** Plain-Markdown views of the docs for agents: llms.txt, llms-full.txt and `.md` pages. */
export const docsLlms = llms(source, {
  renderPage: async (page) => {
    const body = await page.data.getText("processed")

    return [
      `# ${page.data.title}`,
      `> For the complete documentation index, see [llms.txt](${absolute("/llms.txt")}).`,
      page.data.description,
      `Source: ${absolute(page.url)}`,
      body
    ]
      .filter(Boolean)
      .join("\n\n")
  }
})

export const legalSource = loader(legal.toFumadocsSource(), { baseUrl: "/legal" })

export const blogSource = loader(blog.toFumadocsSource(), { baseUrl: "/blog" })
