import { createFileRoute } from "@tanstack/react-router"

import { highlightSnippets } from "../../features/home/model/highlight.ts"
import { snippetIds } from "../../features/home/model/playground-examples.ts"
import { HomePage } from "../../features/home/screens/home-page.tsx"
import { siteImageUrl } from "../../lib/og-urls.ts"
import { organizationLd, pageTitle, seo, softwareLd, webPageLd, websiteLd } from "../../lib/seo.ts"
import { site } from "../../lib/site.ts"

export const Route = createFileRoute("/_marketing/")({
  loader: () => highlightSnippets({ data: snippetIds }),
  head: () =>
    seo({
      description: site.description,
      path: "/",
      image: { url: siteImageUrl("home"), alt: `${site.name}: ${site.tagline}` },
      keywords: site.keywords,
      jsonLd: [
        organizationLd,
        websiteLd,
        softwareLd,
        webPageLd({
          name: pageTitle(),
          description: site.description,
          path: "/",
          image: siteImageUrl("home")
        })
      ]
    }),
  component: Home
})

function Home() {
  const code = Route.useLoaderData()

  return <HomePage code={code} />
}
