import type { ReactNode } from "react"

import { Link } from "@tanstack/react-router"

import { BadgeCheckIcon } from "lucide-react"

import { GitHubIcon } from "../../../components/icons/github-icon.tsx"
import { XIcon } from "../../../components/icons/x-icon.tsx"
import { EnsforgeLogo } from "../../../components/logos/logos.tsx"
import { documentedPackages } from "../../../lib/packages.ts"
import { site } from "../../../lib/site.ts"

import { Container } from "../../../components/marketing/section.tsx"
import { ParticleWordmark } from "./particle-wordmark.tsx"

const social =
  "inline-flex items-center gap-2 rounded-md border border-(--ek-line-strong) px-3 py-2 text-sm text-fd-foreground transition-colors hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-fd-ring"

const link =
  "rounded-sm text-fd-muted-foreground transition-colors hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-ring"

const external = [
  { label: "ENS docs", href: "https://docs.ens.domains", title: "ENS documentation" },
  { label: "Effect", href: "https://effect.website", title: "Effect website" },
  { label: "npm @ensforge", href: site.npm, title: `${site.name} packages on npm` }
] as const

function Column({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-w-36 flex-col gap-4">
      <p className="font-mono text-xs text-fd-foreground/70">{title}</p>
      <ul className="flex flex-col gap-2.5 text-sm">{children}</ul>
    </div>
  )
}

/**
 * Link columns, then the wordmark as an interactive dot field cropped by the bottom bar, then
 * the licence line.
 */
export function MarketingFooter() {
  return (
    <footer className="relative overflow-hidden border-t border-(--ek-line)">
      <Container className="relative flex max-w-[1400px] flex-col gap-12 pt-16 pb-12 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col gap-4">
          <Link
            to="/"
            title={`${site.name} home`}
            data-ph-capture-attribute-location="footer"
            className="flex w-fit items-center gap-2.5"
            aria-label={`${site.name} home`}
          >
            <EnsforgeLogo className="size-6" />
            <span className="font-semibold">{site.name}</span>
          </Link>
          <p className="max-w-72 text-sm leading-relaxed text-fd-muted-foreground">
            Look up names, read and write records, and register and manage names in TypeScript. One API, and every ENS
            name works the same way.
          </p>
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-fd-muted-foreground">
              Built by{" "}
              <a
                href={site.publisherUrl}
                title="Namespace, an official ENS Service Provider"
                target="_blank"
                rel="noreferrer"
                className="text-fd-foreground underline decoration-(--ek-line-strong) underline-offset-4 transition-colors hover:decoration-fd-foreground"
              >
                Namespace
              </a>{" "}
              Inc.
            </p>
            <p className="inline-flex items-center gap-2 rounded-full border border-(--ek-line-strong) bg-fd-card/60 py-1 ps-2 pe-2.5 text-xs text-fd-foreground">
              <img
                src="/brand/ens/ens-mark-Blue.svg"
                alt="ENS"
                width={12}
                height={14}
                className="h-3.5 w-auto"
              />
              ENS Service Provider
              <BadgeCheckIcon aria-hidden="true" className="size-3.5 text-ek-accent" />
            </p>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <a
              href={site.github}
              title={`${site.name} on GitHub`}
              target="_blank"
              rel="noreferrer"
              className={social}
            >
              <GitHubIcon className="size-4" />
              GitHub
            </a>
            {site.twitter ?
              (
                <a
                  href={`https://x.com/${site.twitter.slice(1)}`}
                  title={`${site.name} on X`}
                  target="_blank"
                  rel="noreferrer"
                  className={social}
                >
                  <XIcon className="size-3.5" />
                  {site.twitter}
                </a>
              ) :
              null}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-10 gap-y-10 sm:flex sm:gap-16">
          <Column title="Docs">
            {documentedPackages.map((pkg) => (
              <li key={pkg.slug}>
                <Link
                  to="/docs/$"
                  params={{ _splat: pkg.slug }}
                  title={`${pkg.name} documentation`}
                  data-ph-capture-attribute-location="footer"
                  className={link}
                >
                  {pkg.name}
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/docs/$"
                params={{ _splat: "reference" }}
                title="API reference"
                data-ph-capture-attribute-location="footer"
                className={link}
              >
                API reference
              </Link>
            </li>
          </Column>
          <Column title="Resources">
            {external.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  title={item.title}
                  target="_blank"
                  rel="noreferrer"
                  className={link}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </Column>
        </div>
      </Container>

      <ParticleWordmark className="mt-4" />

      <div className="relative border-t border-(--ek-line) bg-fd-background">
        <Container className="flex max-w-[1400px] flex-col gap-2 py-5 font-mono text-xs text-fd-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 Namespace Inc. · Apache-2.0</span>
          <span className="flex items-center gap-4">
            <Link
              to="/terms"
              title="Terms of use"
              data-ph-capture-attribute-location="footer"
              className={link}
            >
              Terms
            </Link>
            <Link
              to="/privacy"
              title="Privacy policy"
              data-ph-capture-attribute-location="footer"
              className={link}
            >
              Privacy
            </Link>
            <span className="flex items-center gap-2">
              <span className="size-1.5 rounded-full bg-ek-accent" />
              Built on Effect
            </span>
          </span>
        </Container>
      </div>
    </footer>
  )
}
