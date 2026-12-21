import { readFileSync } from "node:fs"
import * as Path from "node:path"

import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier"

/** The examples' folder: `ai-docs/src` at the repository root. The docs build runs in `apps/docs`. */
const examplesRoot = Path.resolve(process.cwd(), "../../ai-docs/src")

// The unified types, as Fumadocs names them, so this needs no direct mdast or vfile dependency.
type VFile = Parameters<typeof replaceSource>[0]
type Nodes = Parameters<typeof replaceSource>[1]

interface MdxNode {
  type: string
  name?: string | null
  attributes?: ReadonlyArray<{ readonly type: string; readonly name?: string; readonly value?: unknown }>
  children?: Array<MdxNode>
  [key: string]: unknown
}

/** An example's code and title: the file without its leading JSDoc, and the JSDoc's `@title`. */
export function readExample(file: string): { readonly title: string; readonly code: string; readonly lang: string } {
  // A missing or misspelled file fails the build, so a guide never ships without its example.
  const source = readFileSync(Path.join(examplesRoot, file), "utf8")
  const jsdoc = /^\s*\/\*\*([\s\S]*?)\*\/\s*/.exec(source)
  const title = /@title\s+(.+)/.exec(jsdoc?.[1] ?? "")?.[1]?.trim()
  if (title === undefined) throw new Error(`The example ${file} has no @title in its leading JSDoc.`)

  return {
    title,
    code: source.slice(jsdoc?.[0].length ?? 0).trimEnd(),
    lang: file.endsWith(".tsx") ? "tsx" : "ts"
  }
}

const fileOf = (node: MdxNode) => {
  const attribute = node.attributes?.find((entry) => entry.type === "mdxJsxAttribute" && entry.name === "file")
  if (typeof attribute?.value !== "string") throw new Error("<Example> needs a file attribute with a string path.")

  return attribute.value
}

/**
 * Replaces `<Example file="01_start/01_make-a-client.ts" />` with the example's code block, titled by its `@title`.
 * The code is read at build time, so it is highlighted like any other block and stays in the page's Markdown.
 */
export function remarkExample() {
  return (tree: MdxNode, file: VFile): void => {
    const transform = (node: MdxNode): void => {
      for (const child of node.children ?? []) {
        if (child.type !== "mdxJsxFlowElement" || child.name !== "Example") {
          transform(child)
          continue
        }

        const { title, code, lang } = readExample(fileOf(child))
        const meta = `title=${JSON.stringify(title)}`
        let fence = "```"
        while (code.includes(fence)) fence += "`"

        // The page's Markdown (llms.txt, `.md` pages, search) is cut from the authored source, so it needs the code
        // too. The node keeps its identity and position, which tie it to that replacement.
        replaceSource(file, child as Nodes, `${fence}${lang} ${meta}\n${code}\n${fence}`)
        for (const key of Object.keys(child)) if (key !== "position") delete child[key]
        Object.assign(child, { type: "code", lang, meta, value: code })
      }
    }

    transform(tree)
  }
}
