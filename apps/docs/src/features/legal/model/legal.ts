import { notFound } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"

import { legal } from "../../../lib/content/legal.ts"
import { legalSource } from "../../../lib/source.ts"
import type { LegalData } from "../screens/legal-page.tsx"

/** Loads a terms or privacy page's frontmatter on the server and preloads its compiled body. */
export const loadLegal = createServerFn({ method: "GET" })
  .validator((slug: "terms" | "privacy") => slug)
  .handler(async ({ data: slug }): Promise<LegalData> => {
    const page = legalSource.getPage([slug])
    if (!page) throw notFound()

    return {
      path: page.path,
      title: page.data.title,
      description: page.data.description ?? "",
      updated: page.data.updated
    }
  })

export const preloadLegal = (path: string) => legal.client().getPage(path)?.preload()
