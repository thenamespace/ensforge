import { createFileRoute } from "@tanstack/react-router"

import { site } from "../../lib/site.ts"

export const Route = createFileRoute("/blog/rss.xml")({
  server: {
    handlers: {
      GET: async () => {
        if (!site.blogEnabled) return new Response("Not found", { status: 404 })

        const { blogFeed } = await import("../../features/blog/model/feed.server.ts")

        return new Response(await blogFeed(), {
          headers: {
            "Content-Type": "application/rss+xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600"
          }
        })
      }
    }
  }
})
