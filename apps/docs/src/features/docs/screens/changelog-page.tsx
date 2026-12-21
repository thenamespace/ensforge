import { type ComponentProps, useEffect } from "react"

import type * as PageTree from "fumadocs-core/page-tree"
import { DocsLayout } from "fumadocs-ui/layouts/spacious"
import { DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/layouts/spacious/page"

import { track } from "../../../lib/analytics/client.ts"
import { getPackage, releasesUrl } from "../../../lib/packages.ts"
import { DocsChromeAnalytics } from "../components/analytics.tsx"
import { ChangelogPagination, ChangelogTimeline } from "../components/changelog.tsx"
import { baseOptions } from "../model/layout.tsx"
import { tabs } from "../model/tabs.tsx"

/** A package's changelog: its GitHub releases, newest first, beside its guides. */
export function ChangelogScreen(
  { slug, page, pageTree, releases, nextPage, unavailable }: {
    readonly slug: string
    readonly page: number
    readonly pageTree: PageTree.Root
    readonly releases: ComponentProps<typeof ChangelogTimeline>["releases"]
    readonly nextPage?: number | undefined
    readonly unavailable: boolean
  }
) {
  useEffect(() => {
    track("changelog_viewed", {
      package: slug,
      page,
      release_count: releases.length,
      unavailable
    })
  }, [slug, page, releases.length, unavailable])

  const pkg = getPackage(slug)
  if (!pkg) throw new Error(`Unknown package: ${slug}`)

  const releasesLink = (label: string) => (
    <a
      href={releasesUrl(pkg)}
      title={`${pkg.npm} releases on GitHub`}
      className="underline underline-offset-4"
    >
      {label}
    </a>
  )

  return (
    <DocsLayout {...baseOptions(pkg)} tree={pageTree} tabs={tabs}>
      <DocsChromeAnalytics />
      <DocsPage toc={[]}>
        <DocsTitle>Changelog</DocsTitle>
        <DocsDescription className="mb-2">
          Release notes for <code>{pkg.npm}</code>, newest first, from {releasesLink("its GitHub releases")}.
        </DocsDescription>
        <div className="border-t pt-6">
          {unavailable ?
            (
              <p className="text-fd-muted-foreground">
                The releases could not be loaded right now. Read them {releasesLink("on GitHub")}.
              </p>
            ) :
            <ChangelogTimeline releases={releases} slug={slug} />}
          <ChangelogPagination
            slug={slug}
            newer={page > 1 ? page - 1 : undefined}
            older={nextPage}
            className="mt-10"
          />
        </div>
      </DocsPage>
    </DocsLayout>
  )
}
