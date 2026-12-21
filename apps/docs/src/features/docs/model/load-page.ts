import { notFound } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { getBreadcrumbItems } from "fumadocs-core/breadcrumb"

import { describeDocsPage } from "../../../lib/analytics/docs-page.ts"
import { getPackage } from "../../../lib/packages.ts"
import { site } from "../../../lib/site.ts"
import { source } from "../../../lib/source.ts"
import { sidebarTree } from "./page-tree.ts"

/** The collection a docs page compiles from: the guides, or the reference mounted at `reference/`. */
export type DocsCollection = "docs" | "reference"

/**
 * A docs page's data for its route: where its content is, its sidebar, and what its head and analytics need. Runs on
 * the server, so the page loaders stay out of the browser.
 */
export const loadDocsPage = createServerFn({ method: "GET" })
  .validator((slugs: Array<string>) => slugs)
  .handler(async ({ data: slugs }) => {
    const page = source.getPage(slugs)
    if (!page) throw notFound()

    // Reference pages belong to the package after `reference/` (the landing to none).
    const isReference = page.type === "reference"
    const pkg = getPackage(isReference ? page.slugs[1] : page.slugs[0])
    const section = isReference ? `${pkg?.name ?? "API"} Reference` : (pkg?.name ?? "Docs")

    // The git modified date ships with the compiled page in async mode; generated pages have none.
    const loaded = await page.data.load()
    const lastModified = "lastModified" in loaded && loaded.lastModified instanceof Date
      ? loaded.lastModified
      : undefined

    // The trail the page shows: the reference breadcrumb starts at the reference landing and ends at the page; guides
    // show their folders only, so theirs starts at the package's docs. Index pages repeat their folder's URL, and
    // unlinked folders cannot be list items.
    const trail = getBreadcrumbItems(page.url, source.getPageTree(), { includePage: true })
    const breadcrumbs = [
      isReference
        ? { name: "Reference", path: "/docs/reference" }
        : { name: `${pkg?.name ?? site.name} docs`, path: `/docs/${page.slugs[0] ?? ""}` },
      ...trail.flatMap((item) => item.url && typeof item.name === "string" ? [{ name: item.name, path: item.url }] : [])
    ].filter((item, index, all) => item.path !== all[index - 1]?.path)

    // A few pages share a title (`Quick start` in each package, a module in two packages); name the section in those.
    const shared = source
      .getPages()
      .some((other) => other.url !== page.url && other.data.title === page.data.title)

    const { docKind, apiName } = describeDocsPage(page.slugs, page.data.title)
    // Only guides carry search keywords and a publish date; the reference has neither.
    const frontmatter = page.type === "docs" ? page.data : undefined

    return {
      collection: page.type satisfies DocsCollection,
      // The file within its collection's folder, which the browser loads the compiled page by.
      path: isReference ? page.path.slice("reference/".length) : page.path,
      packageSlug: pkg?.slug,
      analytics: { docKind, apiName: apiName ?? null },
      pageTree: await source.serializePageTree(sidebarTree(source.getPageTree(), page.url)),
      meta: {
        url: page.url,
        slugs: page.slugs,
        title: page.data.title,
        headTitle: shared ? `${page.data.title} (${section})` : page.data.title,
        breadcrumbs,
        description: page.data.description ?? `${page.data.title} in the ${pkg?.name ?? site.name} docs.`,
        section,
        isReference,
        keywords: [...(frontmatter?.keywords ?? [])],
        published: frontmatter?.published,
        modified: lastModified?.toISOString()
      }
    }
  })

/** What `loadDocsPage` returns. */
export type DocsPageData = Awaited<ReturnType<typeof loadDocsPage>>
