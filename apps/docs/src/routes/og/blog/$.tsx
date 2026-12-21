import { createFileRoute } from "@tanstack/react-router"

import { BlogImage } from "../../../features/og/components/templates.tsx"
import { ogResponse } from "../../../features/og/model/render.tsx"
import { getAuthor } from "../../../lib/blog/authors.ts"
import { categoryLabels, formatShortDate } from "../../../lib/blog/format.ts"
import { getBlogPage } from "../../../lib/blog/posts.ts"
import { site } from "../../../lib/site.ts"

export const Route = createFileRoute("/og/blog/$")({
  server: {
    handlers: {
      GET: ({ params }) => {
        if (!site.blogEnabled) return new Response("Not found", { status: 404 })

        // `.png` comes from links shared before the switch to WebP.

        const slug = (params._splat ?? "").replace(/\.(webp|png)$/, "")
        const page = getBlogPage(slug)
        if (!page) return new Response("Not found", { status: 404 })

        const { data } = page
        const names = data.authors.map((id) => getAuthor(id)?.name ?? id)

        return ogResponse(
          <BlogImage
            accent={data.package ?? "kit"}
            category={categoryLabels[data.category].one}
            date={formatShortDate(data.published)}
            title={data.title}
            byline={`By ${names.join(", ")}`}
          />
        )
      }
    }
  }
})
