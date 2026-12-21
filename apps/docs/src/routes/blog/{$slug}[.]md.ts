import { createFileRoute } from "@tanstack/react-router"

import { postMarkdown } from "../../features/agents/model/blog-markdown.ts"
import { markdownHeaders } from "../../lib/agent-headers.ts"
import { countAgentRead } from "../../lib/analytics/agent.ts"
import { site } from "../../lib/site.ts"

/** A blog post as Markdown: `/blog/<slug>.md`. */
export const Route = createFileRoute("/blog/{$slug}.md")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        if (!site.blogEnabled) return new Response("Not found", { status: 404 })

        const body = await postMarkdown(params.slug)
        if (!body) return new Response("Not found", { status: 404 })

        await countAgentRead(request, "md")

        return new Response(body, { headers: markdownHeaders })
      }
    }
  }
})
