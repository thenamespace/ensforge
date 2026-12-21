const handWritten = new Set(["entry-points", "known-limitations", "glossary"])

/**
 * Where a docs path from before the API reference moved to `/docs/reference` lives now, as slugs:
 * `sdk/reference/actions/record/get` → `reference/sdk/record/get`, and an error code's page (`reference/errors/NOT_OWNER`,
 * the `docsUrl` of 1.2's errors, or `sdk/errors/NOT_OWNER` before it) → the errors guide, since 1.3's codes repeat
 * across families. `undefined` for every other path.
 */
function movedReference(slugs: ReadonlyArray<string>): Array<string> | undefined {
  const [pkg, section, ...rest] = slugs
  if (pkg === undefined) return undefined

  if (pkg === "reference" && section === "errors" && rest.length > 0) return ["sdk", "errors"]
  // Only an error code below it moved: `sdk/errors` itself is the errors guide.
  if (pkg === "sdk" && section === "errors" && rest.length > 0) return ["sdk", "errors"]
  if (section !== "reference") return undefined

  const [first, ...tail] = rest
  if (pkg === "sdk" && first !== undefined && handWritten.has(first)) return ["reference", first]
  // Actions sat in an `actions` folder and hooks in `hooks`; both are now the package's top level.
  if ((first === "actions" && pkg !== "react") || (first === "hooks" && pkg === "react")) {
    return ["reference", pkg, ...tail]
  }

  return ["reference", pkg, ...rest]
}

/**
 * `@ensforge/hca` became part of the sdk in 1.3, so its docs moved there: `/docs/hca/changelog` to the sdk's
 * changelog, every other `/docs/hca` page to the sdk's docs.
 */
function movedHca(slugs: ReadonlyArray<string>): Array<string> | undefined {
  const [pkg, page] = slugs
  if (pkg !== "hca") return undefined

  return page === "changelog" ? ["sdk", "changelog"] : ["sdk"]
}

/** Where a docs path that moved lives now, as slugs; `undefined` for every other path. */
export function movedPage(slugs: ReadonlyArray<string>): Array<string> | undefined {
  return movedHca(slugs) ?? movedReference(slugs)
}
