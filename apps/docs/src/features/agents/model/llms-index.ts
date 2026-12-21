import { getPackage } from "../../../lib/packages.ts"
import { getPageMarkdownUrl } from "../../../lib/shared.ts"
import { absolute, site } from "../../../lib/site.ts"
import { source } from "../../../lib/source.ts"
import { blogLlmsSection } from "./blog-markdown.ts"

const agentInstructions = `## Instructions for agents

- Use \`@ensforge/sdk\`. Create one client and reuse it: \`const ens = Ensforge.make({ chain: mainnet })\`, with \`transports\` for your own RPCs.
- Call functions with the client first: \`await Records.getAddress(ens, { name: "nick.eth" })\`. Prefer this Promise API; the Effect API (\`@ensforge/sdk/effect\`) is for code that already uses Effect.
- Names are normalised and validated for you. Do not call \`normalize\` before passing a name.
- Reads return \`null\` for a missing record. Failures reject with an error that has a \`code\`, a \`hint\` and a \`docsUrl\`.
- Writes are values: build one (\`Records.set({ … })\`) and send it with \`Write.send(ens, write)\`. The client needs a \`wallet\` or an \`account\` to send.
- Each docs page is also served as Markdown: append \`.md\` to its URL.`

/** Pages an agent should read first, in order, as docs slugs. Pages that do not exist yet are skipped. */
const corePages = [
  ["sdk"],
  ["react"],
  ["contracts"],
  ["testing"],
  ["reference"]
] as const

interface ListedPage {
  readonly url: string
  readonly slugs: Array<string>
  readonly data: { readonly title: string; readonly description?: string | undefined }
}

const pageLine = (page: ListedPage) =>
  `- [${page.data.title}](${absolute(getPageMarkdownUrl(page))}): ${page.data.description ?? ""}`.trimEnd()

/**
 * The core pages first. Every other docs page goes under Optional: package guides by package, and the API reference
 * (`reference/<package>/<module>`) by package.
 */
function docsIndex() {
  const core = corePages.flatMap((slugs) => {
    const page = source.getPage([...slugs])
    return page ? [page] : []
  })
  const coreUrls = new Set(core.map((page) => page.url))
  const groups = new Map<string, Array<string>>()
  const reference = new Map<string, Array<string>>()

  for (const page of source.getPages()) {
    if (coreUrls.has(page.url)) continue
    const [first, second] = page.slugs
    const [map, key] = first === "reference" ? [reference, second ?? "reference"] : [groups, first ?? "docs"]
    map.set(key, [...(map.get(key) ?? []), pageLine(page)])
  }

  const section = (level: string, entries: Map<string, Array<string>>) =>
    [...entries].map(([slug, lines]) => `${level} ${getPackage(slug)?.npm ?? slug}\n\n${lines.join("\n")}`)

  return [
    `## Core docs\n\n${core.map(pageLine).join("\n")}`,
    `## Optional\n\n${[...section("###", groups), "### API reference", ...section("####", reference)].join("\n\n")}`
  ].join("\n\n")
}

/** The llms.txt index: what ensforge is, how to use it, and every docs page. */
export function llmsIndex(): string {
  return [
    `# ${site.name}`,
    `> ${site.description}`,
    agentInstructions,
    "## Pages",
    [
      `- [Home](${absolute("/index.md")}): what ${site.name} is.`,
      ...(site.blogEnabled ? [`- [Blog](${absolute("/blog.md")}): release notes and guides.`] : []),
      `- [Full docs as one file](${absolute("/llms-full.txt")})`
    ].join("\n"),
    docsIndex(),
    site.blogEnabled ? blogLlmsSection() : ""
  ]
    .filter(Boolean)
    .join("\n\n")
}
