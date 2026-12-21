import { createMiddleware } from "@tanstack/react-start"

import { isMarkdownPreferred } from "fumadocs-core/negotiation"

import { landingMarkdown, landingPaths } from "./landing-markdown.ts"

import { markdownHeaders } from "../../../lib/agent-headers.ts"
import { countAgentRead } from "../../../lib/analytics/agent.ts"
import { defaultPackage, getChangelogPackage } from "../../../lib/packages.ts"
import { site } from "../../../lib/site.ts"
import { docsLlms, source } from "../../../lib/source.ts"

/**
 * Serves the Markdown version of a landing, docs or blog page when the client asks for `text/markdown`, so agents
 * get clean text from the same URL people read. Everything else passes through.
 */
export const markdownNegotiation = createMiddleware({ type: "request" }).server(
  async ({ request, next }) => {
    const { pathname } = new URL(request.url)

    if (pathname.endsWith(".md") || !isMarkdownPreferred(request)) return next()

    const landing = landingPaths[pathname]

    if (landing) {
      await countAgentRead(request, "negotiated")
      return new Response(landingMarkdown(landing), { headers: markdownHeaders })
    }

    if (site.blogEnabled && (pathname === "/blog" || pathname.startsWith("/blog/"))) {
      const { blogIndexMarkdown, postMarkdown } = await import("./blog-markdown.ts")
      const slug = pathname.slice("/blog/".length).replace(/\/$/, "")
      const body = slug ? await postMarkdown(slug) : await blogIndexMarkdown()

      if (!body) return next()

      await countAgentRead(request, "negotiated")
      return new Response(body, { headers: markdownHeaders })
    }

    const isDocs = pathname === "/docs" || pathname.startsWith("/docs/")

    if (!isDocs) return next()

    const slugs = pathname.slice("/docs".length).split("/").filter(Boolean)
    const changelog = getChangelogPackage(slugs)

    if (changelog) {
      await countAgentRead(request, "negotiated")
      const { changelogMarkdown } = await import("../../../lib/changelog.server.ts")
      return new Response(await changelogMarkdown(changelog), { headers: markdownHeaders })
    }

    const page = source.getPage(slugs.length > 0 ? slugs : [defaultPackage])

    if (!page) return next()

    await countAgentRead(request, "negotiated")

    return new Response(await docsLlms.page(page), { headers: markdownHeaders })
  }
)
