import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Order from "effect/Order"
import * as Path from "effect/Path"
import type * as PlatformError from "effect/PlatformError"
import * as Str from "effect/String"

import { CheckFailed } from "../errors.ts"

/** An `index.md`: the frontmatter a guide declares, and the markdown after it. */
export interface Index {
  readonly title: string | undefined
  readonly description: string | undefined
  readonly body: string
}

/** What an example's leading JSDoc says, and its code without it. */
export interface Example {
  readonly title: string
  readonly description: string | undefined
  readonly code: string
}

/** One rendered piece of a document: a block of markdown, or one line of a link list. */
interface Piece {
  readonly text: string
  readonly listItem: boolean
}

/** The document being rendered: where its links are relative to, and the heading level of its inline examples. */
interface Document {
  readonly base: string
  readonly level: number
}

/**
 * Reads an `index.md`. Frontmatter is the guide form (Effect's `ai-docs`): `title` and `description` lines between
 * `---` fences, each value a JSON string or bare text.
 */
export const parseIndex = (text: string): Index => {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (match === null) return { title: undefined, description: undefined, body: Str.trim(text) }

  const fields = new Map<string, string>()
  for (const line of Str.split(match[1]!, "\n")) {
    const field = /^([A-Za-z]+):\s*(.*)$/.exec(line)
    if (field === null) continue
    const value = Str.trim(field[2]!)
    fields.set(field[1]!, value.startsWith("\"") ? JSON.parse(value) : value)
  }

  return {
    title: fields.get("title"),
    description: fields.get("description"),
    body: Str.trim(text.slice(match[0].length))
  }
}

/**
 * Reads an example: the `@title` and description of its leading JSDoc block, and the code after it. Without a
 * `@title`, the title is the file name without its numeric prefix.
 */
export const parseExample = (fileName: string, text: string): Example => {
  const stem = fileName.replace(/\.tsx?$/, "")
  const fallback: string = Str.capitalize(Str.trim(stem.replace(/^\d+/, "").replace(/[-_]/g, " ")))
  const doc = /^\s*\/\*\*\n((?: \*.*\n)*?) \*\/\n?/.exec(text)
  if (doc === null) return { title: fallback, description: undefined, code: Str.trim(text) }

  let title = fallback
  const description: Array<string> = []
  for (const line of Str.split(Str.trimEnd(doc[1]!), "\n")) {
    const content = line.replace(/^ \*\s?/, "")
    if (content.startsWith("@title")) title = Str.trim(content.slice("@title".length))
    else description.push(content)
  }

  return {
    title,
    description: Str.trim(Arr.join(description, "\n")) || undefined,
    code: Str.trim(text.slice(doc[0].length))
  }
}

const linkItem = (title: string, link: string, description: string | undefined): string => {
  const item = `- **[${title}](${link})**`
  if (description === undefined) return item
  if (!description.includes("\n")) return `${item}: ${description}`

  return `${item}:\n${Arr.join(Arr.map(Str.split(description, "\n"), (line) => `  ${line}`), "\n")}`
}

// Consecutive link items form one list; everything else is separated by a blank line.
const joinPieces = (pieces: ReadonlyArray<Piece>): string =>
  pieces.reduce(
    (text, piece, i) =>
      i === 0 ? piece.text : `${text}${piece.listItem && pieces[i - 1]!.listItem ? "\n" : "\n\n"}${piece.text}`,
    ""
  )

/**
 * Renders `ai-docs/src` the way Effect's `ai-docgen` does, with guides: the root `LLMS.md` in `aiDocs`, and an
 * `LLMS.md` in every folder whose `index.md` has a `title` and a `description`. Returns each file's content by
 * absolute path. Links in the root document are relative to the folder above `aiDocs` (the package root, where the
 * build copies it as `AGENTS.md`), and links in a guide to the guide's folder.
 */
export const render = Effect.fnUntraced(function*(aiDocs: string): Effect.fn.Return<
  Map<string, string>,
  CheckFailed | PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  const outputs = new Map<string, string>()
  const problems: Array<string> = []

  const readIndex = Effect.fnUntraced(function*(dir: string) {
    const file = path.join(dir, "index.md")
    if (!(yield* fs.exists(file))) return undefined

    return parseIndex(yield* fs.readFileString(file))
  })

  const link = (document: Document, target: string) => `./${path.relative(document.base, target)}`

  const renderFolder = Effect.fnUntraced(function*(
    dir: string,
    document: Document
  ): Effect.fn.Return<Array<Piece>, PlatformError.PlatformError> {
    const pieces: Array<Piece> = []
    const index = yield* readIndex(dir)
    if (index !== undefined && index.body !== "") pieces.push({ text: index.body, listItem: false })

    const entries = Arr.sort(yield* fs.readDirectory(dir), Order.String)
    const hasInline = entries.some((entry) => entry.startsWith("0") && /\.tsx?$/.test(entry))
    let linkedExamples = 0

    for (const entry of entries) {
      const file = path.join(dir, entry)
      if ((yield* fs.stat(file)).type === "Directory") {
        if (entry === "fixtures") continue

        const sub = yield* readIndex(file)
        if (sub?.title === undefined && sub?.description === undefined) {
          pieces.push(...(yield* renderFolder(file, document)))
          continue
        }
        if (sub.title === undefined || sub.description === undefined) {
          problems.push(`${path.join(file, "index.md")}: a guide's frontmatter needs both a title and a description`)
          continue
        }

        yield* renderGuide(file, sub.title)
        pieces.push({
          text: linkItem(sub.title, link(document, path.join(file, "LLMS.md")), sub.description),
          listItem: true
        })
        continue
      }
      if (!/\.tsx?$/.test(entry)) continue

      const example = parseExample(entry, yield* fs.readFileString(file))
      if (entry.startsWith("0")) {
        const heading = `${"#".repeat(document.level)} ${example.title}`
        const description = example.description === undefined ? "" : `${example.description}\n\n`
        pieces.push({ text: `${heading}\n\n${description}\`\`\`ts\n${example.code}\n\`\`\``, listItem: false })
        continue
      }

      if (hasInline && linkedExamples === 0) {
        pieces.push({ text: `${"#".repeat(document.level)} More examples`, listItem: false })
      }
      linkedExamples++
      pieces.push({ text: linkItem(example.title, link(document, file), example.description), listItem: true })
    }

    return pieces
  })

  const renderGuide = Effect.fnUntraced(function*(dir: string, title: string) {
    const pieces = yield* renderFolder(dir, { base: dir, level: 2 })
    outputs.set(path.join(dir, "LLMS.md"), `${joinPieces([{ text: `# ${title}`, listItem: false }, ...pieces])}\n`)
  })

  const root = yield* renderFolder(path.join(aiDocs, "src"), { base: path.dirname(aiDocs), level: 3 })
  outputs.set(path.join(aiDocs, "LLMS.md"), `${joinPieces(root)}\n`)

  if (problems.length > 0) return yield* CheckFailed.make({ check: "ai-docs", problems })

  return outputs
})
