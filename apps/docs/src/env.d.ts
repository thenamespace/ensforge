/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin for canonical URLs, Open Graph images and the sitemap. */
  readonly VITE_SITE_URL?: string
  /** PostHog project key (public). Analytics stays off without it. */
  readonly VITE_POSTHOG_KEY?: string
  /** PostHog ingestion host. Defaults to the managed reverse proxy. */
  readonly VITE_POSTHOG_HOST?: string
  /** Git SHA of the deploy, set at build time. */
  readonly VITE_RELEASE: string
  /** Whether the API reference was generated before the build. Set by `vite.config.ts`. */
  readonly VITE_HAS_REFERENCE: boolean
}
