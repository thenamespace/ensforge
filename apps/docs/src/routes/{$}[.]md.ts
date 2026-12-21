import { createFileRoute } from "@tanstack/react-router"

import { blogIndexMarkdown } from "../features/agents/model/blog-markdown.ts"
import { isLandingPage, landingMarkdown } from "../features/agents/model/landing-markdown.ts"
import { markdownHeaders } from "../lib/agent-headers.ts"
import { countAgentRead } from "../lib/analytics/agent.ts"
import { site } from "../lib/site.ts"

/** The landing pages and the blog index as Markdown: `/index.md`, `/blog.md`. */
export const Route = createFileRoute("/{$}.md")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const page = params._splat ?? ""

        if (page === "blog" && site.blogEnabled) {
          await countAgentRead(request, "md")
          return new Response(await blogIndexMarkdown(), { headers: markdownHeaders })
        }

        if (!isLandingPage(page)) return new Response("Not found", { status: 404 })

        await countAgentRead(request, "md")

        return new Response(landingMarkdown(page), { headers: markdownHeaders })
      }
    }
  }
})
