import { createFileRoute } from "@tanstack/react-router"

import { SiteImage } from "../../features/og/components/templates.tsx"
import { ogResponse } from "../../features/og/model/render.tsx"
import type { SitePage } from "../../lib/og-urls.ts"

const isSitePage = (page: string): page is SitePage => page === "home" || page === "blog"

export const Route = createFileRoute("/og/$")({
  server: {
    handlers: {
      GET: ({ params }) => {
        // `.png` comes from links shared before the switch to WebP.
        const page = (params._splat ?? "").replace(/\.(webp|png)$/, "")
        if (!isSitePage(page)) return new Response("Not found", { status: 404 })

        return ogResponse(<SiteImage page={page} />)
      }
    }
  }
})
