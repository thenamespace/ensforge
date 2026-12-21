export type DocKind = "guide" | "migration" | "reference_module" | "reference_other"

/**
 * What kind of docs page this is and, on a reference module page, the module it documents (its title, such as
 * `Records`). `slugs` is its URL without `/docs`: a module page is `reference/<package>/<module>`.
 */
export function describeDocsPage(
  slugs: ReadonlyArray<string>,
  title: string
): { readonly docKind: DocKind; readonly apiName: string | undefined } {
  if (slugs[0] !== "reference") {
    // Upgrade guides are `<package>/from-<version>`: their `(upgrading)` folder is not part of the URL.
    return { docKind: slugs.at(-1)?.startsWith("from-") ? "migration" : "guide", apiName: undefined }
  }

  return slugs.length === 3
    ? { docKind: "reference_module", apiName: title }
    : { docKind: "reference_other", apiName: undefined }
}
