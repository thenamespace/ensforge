import { createFileRoute, redirect } from "@tanstack/react-router"

import { loadBlogIndex } from "../../../features/blog/model/loaders.ts"
import { blogLd } from "../../../features/blog/model/seo.ts"
import { BlogIndex } from "../../../features/blog/screens/blog-index.tsx"
import { blogDescription } from "../../../lib/blog/format.ts"
import { blogCategories, type BlogCategory } from "../../../lib/blog/taxonomy.ts"
import { siteImageUrl } from "../../../lib/og-urls.ts"
import { breadcrumbLd, seo } from "../../../lib/seo.ts"
import { absolute, site } from "../../../lib/site.ts"

/** `?category=` when it names a category; anything else is dropped. */
const search = (input: Record<string, unknown>): { category?: BlogCategory } => {
  const category = blogCategories.find((value) => value === input["category"])

  return category ? { category } : {}
}

export const Route = createFileRoute("/_marketing/blog/")({
  beforeLoad: () => {
    if (!site.blogEnabled) throw redirect({ to: "/" })
  },
  validateSearch: search,
  loader: () => loadBlogIndex(),
  head: ({ loaderData }) => {
    const image = siteImageUrl("blog")
    const tags = seo({
      title: "Blog",
      description: blogDescription,
      path: "/blog",
      image: { url: image, alt: `${site.name} blog` },
      jsonLd: [
        blogLd(loaderData?.posts ?? []),
        breadcrumbLd([
          { name: site.name, path: "/" },
          { name: "Blog", path: "/blog" }
        ])
      ]
    })

    return {
      ...tags,
      links: [
        ...tags.links,
        { rel: "alternate", type: "text/markdown", href: absolute("/blog.md") }
      ]
    }
  },
  component: Page
})

function Page() {
  const { posts } = Route.useLoaderData()
  const { category } = Route.useSearch()

  return <BlogIndex posts={posts} category={category} />
}
