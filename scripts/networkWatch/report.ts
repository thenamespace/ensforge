import * as Arr from "effect/Array"

/** What a watch area checks. */
export type Area =
  | "upstream"
  | "code"
  | "proxies"
  | "controllers"
  | "factories"
  | "l2"
  | "namespace"
  | "canary"
  | "indexer"

/**
 * One result of the watch that needs a person. `drift` means the profiles no longer match upstream or the chains.
 * `unreachable` means a check could not run (an RPC or GitHub failed), so its area is unknown, not clean.
 */
export interface Finding {
  readonly area: Area
  readonly kind: "drift" | "unreachable"
  readonly message: string
}

/** The Markdown report of a run: every finding by kind and area, or a line saying the watch is clean. */
export const renderReport = (options: {
  readonly date: string
  readonly areas: ReadonlyArray<Area>
  readonly findings: ReadonlyArray<Finding>
}): string => {
  const header = [
    "# Network watch",
    "",
    `Run on ${options.date}. Areas: ${Arr.join(options.areas, ", ")}.`,
    ""
  ]
  if (options.findings.length === 0) {
    return Arr.join([...header, "No drift: the profiles match upstream and the chains.", ""], "\n")
  }

  const sections = (["drift", "unreachable"] as const).flatMap((kind) => {
    const findings = options.findings.filter((finding) => finding.kind === kind)
    if (findings.length === 0) return []

    const title = kind === "drift" ? "## Drift" : "## Unreachable (these areas were not checked)"
    const areas = options.areas.filter((area) => findings.some((finding) => finding.area === area))

    return [
      title,
      "",
      ...areas.flatMap((area) => [
        `### ${area}`,
        "",
        ...findings.filter((finding) => finding.area === area).map((finding) => `- ${finding.message}`),
        ""
      ])
    ]
  })

  return Arr.join([...header, ...sections], "\n")
}
