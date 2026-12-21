import { createFileRoute, notFound, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"

import { useFumadocsLoader } from "fumadocs-core/source/client"

import { sidebarTree } from "../../features/docs/model/page-tree.ts"
import { movedPage } from "../../features/docs/model/redirects.ts"
import { ChangelogScreen } from "../../features/docs/screens/changelog-page.tsx"
import { docsImageUrl } from "../../lib/og-urls.ts"
import { getChangelogPackage, getPackage } from "../../lib/packages.ts"
import { breadcrumbLd, seo } from "../../lib/seo.ts"
import { site } from "../../lib/site.ts"
import { source } from "../../lib/source.ts"

const loadChangelog = createServerFn({ method: "GET" })
  .validator((input: { readonly slug: string; readonly page: number }) => input)
  .handler(async ({ data: { slug, page } }) => {
    const pkg = getChangelogPackage([slug, "changelog"])
    if (!pkg || !Number.isInteger(page) || page < 1) throw notFound()

    const { packageReleases, releaseHtml } = await import("../../lib/changelog.server.ts")
    // The changelog sits beside the package's guides, so their sidebar stays open.
    const pageTree = await source.serializePageTree(
      sidebarTree(source.getPageTree(), `/docs/${slug}`)
    )

    // GitHub can be down or rate limited; the page still renders and links to the releases.
    const result = await packageReleases(pkg, page).catch(() => undefined)
    if (!result) return { slug, page, pageTree, releases: [], unavailable: true }

    const { entries, nextPage } = result
    if (entries.length === 0 && page > 1) throw notFound()

    const releases = await Promise.all(
      entries.map(async (entry) => ({
        id: entry.id,
        title: entry.title,
        date: entry.date.toISOString(),
        prerelease: entry.prerelease,
        url: entry.url,
        html: await releaseHtml(entry.content ?? "")
      }))
    )

    return { slug, page, pageTree, releases, nextPage, unavailable: false }
  })

export const Route = createFileRoute("/docs/$package/changelog/{-$page}")({
  beforeLoad: ({ params }) => {
    const moved = movedPage([params.package, "changelog"])
    if (moved) throw redirect({ href: `/docs/${moved.join("/")}`, statusCode: 301 })
  },
  component: Page,
  loader: ({ params }) => loadChangelog({ data: { slug: params.package, page: Number(params.page ?? "1") } }),
  head: ({ loaderData }) => {
    if (!loaderData) return {}

    const pkg = getPackage(loaderData.slug)
    const name = pkg?.name ?? site.name
    const path = `/docs/${loaderData.slug}/changelog${loaderData.page > 1 ? `/${loaderData.page}` : ""}`

    return seo({
      title: `${name} changelog${loaderData.page > 1 ? `, page ${loaderData.page}` : ""}`,
      description: `Release notes for ${
        pkg?.npm ?? site.name
      }, newest first, from its GitHub releases: what changed in each published version of the ${name} package.`,
      path,
      type: "article",
      image: { url: docsImageUrl([loaderData.slug]), alt: `${name} changelog` },
      section: name,
      keywords: [name, "changelog", "release notes", pkg?.npm ?? site.name, "ENS"],
      jsonLd: [
        breadcrumbLd([
          { name: `${name} docs`, path: `/docs/${loaderData.slug}` },
          { name: "Changelog", path }
        ])
      ]
    })
  }
})

function Page() {
  return <ChangelogScreen {...useFumadocsLoader(Route.useLoaderData())} />
}
