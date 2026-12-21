import { pageSchema } from "fumadocs-core/source/schema"
import { defineDocs } from "fumadocs-mdx/macro"

/**
 * The API reference `node scripts/bin.ts reference` generates into `.generated/reference` (git-ignored), mounted at
 * `/docs/reference`. Generated pages carry no git history, so they have no modified date.
 */
export const generatedReference = defineDocs({
  dir: ".generated/reference",
  docs: {
    async: true,
    postprocess: { includeProcessedMarkdown: true },
    schema: pageSchema
  }
})

/** A one-page reference that stands in when the generated one is missing, so the site builds without the generator. */
export const placeholderReference = defineDocs({
  dir: "content/reference-placeholder",
  docs: {
    async: true,
    postprocess: { includeProcessedMarkdown: true },
    schema: pageSchema
  }
})

/**
 * The reference the site serves: the generated one when the generator ran. Decided at build time (`vite.config.ts`):
 * in the browser every collection's `docs` is empty, so counting pages would pick the placeholder there.
 */
export const reference = import.meta.env.VITE_HAS_REFERENCE ? generatedReference : placeholderReference
