import { type FC, Suspense, use } from "react"

import type * as PageTree from "fumadocs-core/page-tree"
import { DocsLayout } from "fumadocs-ui/layouts/spacious"
import { DocsBody, DocsDescription, DocsPage, DocsTitle, ViewOptionsPopover } from "fumadocs-ui/layouts/spacious/page"
import type { MDXComponents } from "mdx/types"

import { useMDXComponents } from "../../../components/mdx/mdx.tsx"
import { docs } from "../../../lib/content/docs.ts"
import { reference } from "../../../lib/content/reference.ts"
import { getPackage } from "../../../lib/packages.ts"
import { getPageMarkdownUrl, gitConfig } from "../../../lib/shared.ts"
import { DocsChromeAnalytics, DocsPageAnalytics } from "../components/analytics.tsx"
import { DocsFeedback } from "../components/feedback.tsx"
import { CopyMarkdownButton, OpenInAssistantButtons } from "../components/page-actions.tsx"
import { baseOptions } from "../model/layout.tsx"
import type { DocsPageData } from "../model/load-page.ts"
import { tabs } from "../model/tabs.tsx"

export interface DocsPageScreenProps {
  readonly data: Omit<DocsPageData, "pageTree"> & { readonly pageTree: PageTree.Root }
  /** Components the reference's pages use, beside the shared MDX components. */
  readonly referenceComponents: MDXComponents
  /** The breadcrumb reference pages show above their title. */
  readonly referenceBreadcrumb: FC<{ className?: string | undefined }>
}

/** A guide or reference page in the docs frame: sidebar, page actions, content and feedback. */
export function DocsPageScreen({ data, referenceComponents, referenceBreadcrumb }: DocsPageScreenProps) {
  return (
    <DocsLayout {...baseOptions(getPackage(data.packageSlug))} tree={data.pageTree} tabs={tabs}>
      <DocsChromeAnalytics />
      <Suspense>
        <Content data={data} referenceComponents={referenceComponents} referenceBreadcrumb={referenceBreadcrumb} />
      </Suspense>
    </DocsLayout>
  )
}

function Content({ data, referenceComponents, referenceBreadcrumb }: DocsPageScreenProps) {
  const { collection, path, packageSlug, analytics, meta } = data
  const slug = meta.slugs.join("/")
  const markdownUrl = getPageMarkdownUrl({ slugs: meta.slugs })
  const page = (collection === "reference" ? reference : docs).client().getPage(path)
  if (!page) throw new Error(`Unknown page: ${path}`)

  const { toc } = use(page.load())
  const MDX = page.body
  // Generated reference pages have no source file in the repository to edit.
  const githubUrl = collection === "docs"
    ? `https://github.com/${gitConfig.user}/${gitConfig.repo}/blob/${gitConfig.branch}/content/docs/${path}`
    : undefined

  return (
    <DocsPage toc={toc} {...(meta.isReference ? { slots: { breadcrumb: referenceBreadcrumb } } : {})}>
      <DocsPageAnalytics
        packageSlug={packageSlug ?? meta.slugs[0] ?? ""}
        title={meta.title}
        docKind={analytics.docKind}
        apiName={analytics.apiName ?? undefined}
      />
      <DocsTitle>{meta.title}</DocsTitle>
      <DocsDescription className="mb-2">{meta.description}</DocsDescription>
      <div className="flex flex-row flex-wrap items-center gap-2 border-b pb-6">
        <CopyMarkdownButton markdownUrl={markdownUrl} slug={slug} />
        <OpenInAssistantButtons markdownUrl={markdownUrl} slug={slug} />
        <ViewOptionsPopover markdownUrl={markdownUrl} {...(githubUrl === undefined ? {} : { githubUrl })} />
      </div>
      <DocsBody>
        <MDX components={useMDXComponents(referenceComponents)} />
      </DocsBody>
      <DocsFeedback key={path} slug={slug} />
    </DocsPage>
  )
}
