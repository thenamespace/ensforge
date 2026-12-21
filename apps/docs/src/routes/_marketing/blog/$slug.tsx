import { createFileRoute, redirect } from "@tanstack/react-router"

import { loadBlogPost } from "../../../features/blog/model/loaders.ts"
import { blogPostingLd } from "../../../features/blog/model/seo.ts"
import { PostPage } from "../../../features/blog/screens/post-page.tsx"
import { categoryLabels } from "../../../lib/blog/format.ts"
import { getPackage } from "../../../lib/packages.ts"
import { breadcrumbLd, seo } from "../../../lib/seo.ts"
import { absolute, site } from "../../../lib/site.ts"

export const Route = createFileRoute("/_marketing/blog/$slug")({
  beforeLoad: () => {
    if (!site.blogEnabled) throw redirect({ to: "/" })
  },
  loader: async ({ params }) => {
    const data = await loadBlogPost({ data: params.slug })

    // Loaded here, not imported above: route options are in every page's bundle, and the
    // collection brings every post's frontmatter.
    const { blog } = await import("../../../lib/content/blog.ts")
    await blog.client().getPage(data.path)?.preload()

    return data
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {}

    const { post, image, seo: overrides } = loaderData
    const section = getPackage(post.package)?.name ?? categoryLabels[post.category].one
    const keywords = [
      ...(overrides.keywords ?? []),
      ...post.tags,
      ...(post.package ? [`@ensforge/${post.package}`] : []),
      "ENS",
      "Effect",
      "TypeScript"
    ]
    const creator = post.authors.find((author) => author.x)?.x

    const tags = seo({
      title: overrides.title ?? post.title,
      description: overrides.description ?? post.description,
      path: post.url,
      type: "article",
      image: { url: image.url, alt: image.alt, width: image.width, height: image.height },
      section,
      keywords,
      publishedTime: post.published,
      ...(post.updated ? { modifiedTime: post.updated } : {}),
      authors: post.authors.map((author) => author.url),
      ...(creator ? { twitterCreator: `@${creator}` } : {}),
      ...(overrides.canonical ? { canonical: overrides.canonical } : {}),
      ...(overrides.noindex || post.draft ? { noindex: true } : {}),
      jsonLd: [
        blogPostingLd(post, image, keywords),
        breadcrumbLd([
          { name: site.name, path: "/" },
          { name: "Blog", path: "/blog" },
          { name: post.title, path: post.url }
        ])
      ]
    })

    return {
      ...tags,
      links: [
        ...tags.links,
        { rel: "alternate", type: "text/markdown", href: absolute(`${post.url}.md`) }
      ]
    }
  },
  component: Page
})

function Page() {
  return <PostPage data={Route.useLoaderData()} />
}
