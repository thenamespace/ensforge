import { createFileRoute } from "@tanstack/react-router"

import { DocsImage } from "../../../features/og/components/templates.tsx"
import { docsCard } from "../../../features/og/model/docs-card.ts"
import { ogResponse } from "../../../features/og/model/render.tsx"
import { source } from "../../../lib/source.ts"

export const Route = createFileRoute("/og/docs/$")({
  server: {
    handlers: {
      GET: ({ params }) => {
        // The last segment is the file name (`image.webp`, or `image.png` from links shared before the
        // switch to WebP); the rest are the page's slugs.
        const slugs = (params._splat?.split("/") ?? []).filter(Boolean).slice(0, -1)
        const page = source.getPage(slugs)
        if (!page) return new Response("Not found", { status: 404 })

        return ogResponse(
          <DocsImage
            card={docsCard(page.slugs, page.data.title)}
            description={page.data.description}
          />
        )
      }
    }
  }
})
