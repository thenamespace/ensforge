import { lazy } from "react"

import { createFileRoute, redirect } from "@tanstack/react-router"
import { useFumadocsLoader } from "fumadocs-core/source/client"

import { loadDocsPage } from "../../features/docs/model/load-page.ts"
import { movedPage } from "../../features/docs/model/redirects.ts"
import { DocsPageScreen } from "../../features/docs/screens/docs-page.tsx"
import { ApiMeta, ErrorMeta } from "../../features/reference/components/api-meta.tsx"
import { ReferenceBreadcrumb } from "../../features/reference/components/breadcrumb.tsx"
import { docsImageUrl } from "../../lib/og-urls.ts"
import { getPackage } from "../../lib/packages.ts"
import { breadcrumbLd, seo, techArticleLd } from "../../lib/seo.ts"
import { getPageMarkdownUrl } from "../../lib/shared.ts"
import { absolute, site } from "../../lib/site.ts"

// Only the reference landing renders it; lazy keeps it out of every other page.
const ReferenceHome = lazy(() => import("../../features/reference/components/reference-home.tsx"))

const referenceComponents = { ApiMeta, ErrorMeta, ReferenceHome }

export const Route = createFileRoute("/docs/$")({
  component: Page,
  loader: async ({ params }) => {
    const slugs = params._splat?.split("/").filter(Boolean) ?? []
    const moved = movedPage(slugs)
    if (moved) throw redirect({ href: `/docs/${moved.join("/")}`, statusCode: 301 })
    const data = await loadDocsPage({ data: slugs })

    // Loaded here as well as by the page component, so the page renders without suspending. Imported here: route
    // options ship with every page.
    const content = data.collection === "reference"
      ? (await import("../../lib/content/reference.ts")).reference
      : (await import("../../lib/content/docs.ts")).docs
    await content.client().getPage(data.path)?.preload()

    return data
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {}
    const { meta } = loaderData
    const pkg = getPackage(loaderData.packageSlug)
    const image = docsImageUrl(meta.slugs)

    const keywords = [
      meta.section,
      "ENS",
      "Effect",
      "TypeScript",
      "documentation",
      ...meta.keywords
    ]

    const tags = seo({
      title: meta.headTitle,
      description: meta.description,
      path: meta.url,
      type: "article",
      image: { url: image, alt: `${meta.title}, ${meta.section} documentation` },
      section: meta.section,
      keywords,
      ...(meta.published ? { publishedTime: meta.published } : {}),
      ...(meta.modified ? { modifiedTime: meta.modified } : {}),
      jsonLd: [
        techArticleLd({
          title: meta.title,
          description: meta.description,
          path: meta.url,
          image,
          section: meta.section,
          keywords,
          ...(meta.modified ? { modifiedTime: meta.modified } : {}),
          ...(meta.published ? { publishedTime: meta.published } : {}),
          ...(meta.isReference && pkg
            ? {
              about: {
                "@type": "SoftwareSourceCode",
                name: pkg.npm,
                codeRepository: site.github,
                url: `https://www.npmjs.com/package/${pkg.npm}`,
                programmingLanguage: "TypeScript"
              }
            }
            : {})
        }),
        // Pages without a visible trail (the package and reference landings) get none.
        ...(meta.breadcrumbs.length > 1 ? [breadcrumbLd(meta.breadcrumbs)] : [])
      ]
    })

    // Point agents at the Markdown version of this page.
    return {
      ...tags,
      links: [
        ...tags.links,
        { rel: "alternate", type: "text/markdown", href: absolute(getPageMarkdownUrl(meta)) }
      ]
    }
  }
})

function Page() {
  const data = useFumadocsLoader(Route.useLoaderData())

  return (
    <DocsPageScreen
      data={data}
      referenceComponents={referenceComponents}
      referenceBreadcrumb={ReferenceBreadcrumb}
    />
  )
}
