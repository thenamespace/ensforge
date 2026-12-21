import { getPackage } from "../../../lib/packages.ts"
import { site } from "../../../lib/site.ts"
import { type Accent, accents, type DocsCard } from "../components/templates.tsx"

const isAccent = (value: string): value is Accent => Object.hasOwn(accents, value)

/**
 * How a docs page is labelled: its package and accent, what kind of page it is, and its title. A
 * package's index page takes the package's name as its title, so the four read apart.
 */
export function docsCard(slugs: ReadonlyArray<string>, title: string): DocsCard {
  const [first, second] = slugs
  // API names and error codes (`Records`, `getAddress`, `ConfigError`, `UNKNOWN_CHAIN`), not plain words such as
  // "API reference". Every reference page below a package is a module page.
  const identifier = slugs.length === 3 || (!/\s/.test(title) && /^[a-z]|[._]|[a-z][A-Z]/.test(title))

  if (first !== "reference") {
    const pkg = getPackage(first)
    if (!pkg || !isAccent(pkg.slug)) {
      return { accent: "kit", section: "Docs", kind: "Guide", code: false, title }
    }
    if (slugs.length === 1) {
      const name = pkg.slug === "sdk" ? `${site.name} SDK` : pkg.name
      return { accent: pkg.slug, section: pkg.name, kind: title, code: false, title: name }
    }

    return { accent: pkg.slug, section: pkg.name, kind: "Guide", code: false, title }
  }
  if (second === "errors") {
    const kind = /^[A-Z0-9_]+$/.test(title) ? "Error code" : "Error reference"
    return { accent: "kit", section: "Errors", kind, code: identifier, title }
  }

  const pkg = getPackage(second)
  if (pkg && isAccent(pkg.slug)) {
    return { accent: pkg.slug, section: pkg.name, kind: "API reference", code: identifier, title }
  }

  return { accent: "kit", section: "Docs", kind: "Reference", code: false, title }
}
