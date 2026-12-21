import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"

import { copyAiDocs } from "../aiDocs/copy.ts"
import { generate } from "../aiDocs/generate.ts"

const writeTree = Effect.fnUntraced(function*(root: string, files: Record<string, string>) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path

  for (const [file, content] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, file), content)
  }
})

const example = (title: string, description: string, code: string) =>
  `/**\n * @title ${title}\n *\n * ${description}\n */\n${code}\n`

const sources = {
  "ai-docs/src/index.md": "# Docs\n\nIntro.\n",
  "ai-docs/src/01_basics/index.md": "## Basics\n\nStart here.\n",
  "ai-docs/src/01_basics/01_client.ts": example("Making a client", "One per app.", "export const a = 1"),
  "ai-docs/src/01_basics/10_more.ts": example("More reading", "Later.", "export const b = 2"),
  "ai-docs/src/02_reading/index.md": "## Reading\n",
  "ai-docs/src/02_reading/01_records/index.md":
    "---\ntitle: \"Reading records\"\ndescription: \"Texts and addresses.\"\n---\n\nThe Records module.\n",
  "ai-docs/src/02_reading/01_records/01_profile.ts": example("A profile", "In one request.", "export const c = 3"),
  "ai-docs/src/02_reading/01_records/10_strict.ts": example("Strict reads", "Fail instead.", "export const d = 4"),
  "ai-docs/src/02_reading/01_records/fixtures/01_hidden.ts": "export const hidden = true\n"
}

describe("ai-docs generate", () => {
  it.effect("inlines examples starting with 0, links the others, and writes a guide where index.md has frontmatter", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ai-docs-" })
      yield* writeTree(root, sources)
      const aiDocs = path.join(root, "ai-docs")

      yield* generate({ aiDocs, check: false })

      assert.strictEqual(
        yield* fs.readFileString(path.join(aiDocs, "LLMS.md")),
        [
          "# Docs\n\nIntro.\n\n## Basics\n\nStart here.\n\n### Making a client\n\nOne per app.\n\n```ts\nexport const a = 1\n```",
          "\n\n### More examples\n\n- **[More reading](./ai-docs/src/01_basics/10_more.ts)**: Later.\n\n## Reading\n\n",
          "- **[Reading records](./ai-docs/src/02_reading/01_records/LLMS.md)**: Texts and addresses.\n"
        ].join("")
      )
      assert.strictEqual(
        yield* fs.readFileString(path.join(aiDocs, "src/02_reading/01_records/LLMS.md")),
        "# Reading records\n\nThe Records module.\n\n## A profile\n\nIn one request.\n\n```ts\nexport const c = 3\n```\n\n"
          + "## More examples\n\n- **[Strict reads](./10_strict.ts)**: Fail instead.\n"
      )
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("with check, fails on a stale LLMS.md and on one in a folder that is no longer a guide", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "ai-docs-" })
      yield* writeTree(root, sources)
      const aiDocs = path.join(root, "ai-docs")
      yield* generate({ aiDocs, check: false })
      yield* writeTree(root, {
        "ai-docs/src/01_basics/index.md": "## Basics\n\nChanged.\n",
        "ai-docs/src/01_basics/LLMS.md": "# Old guide\n"
      })

      const error = yield* Effect.flip(generate({ aiDocs, check: true }))

      assert.strictEqual(error._tag, "CheckFailed")
      assert.deepStrictEqual(error._tag === "CheckFailed" ? error.problems : [], [
        path.join(aiDocs, "LLMS.md"),
        `${path.join(aiDocs, "src/01_basics/LLMS.md")} (not a guide)`,
        "run `pnpm ai-docs` and commit the result"
      ])
    }).pipe(Effect.provide(NodeServices.layer)))
})

describe("copyAiDocs", () => {
  it.effect("copies LLMS.md as AGENTS.md and CLAUDE.md, and the guides, examples and README, into the package", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "copy-ai-docs-" })
      yield* writeTree(root, {
        "ai-docs/LLMS.md": "# Docs\n",
        "ai-docs/README.md": "# AI docs\n",
        "ai-docs/package.json": "{}",
        "ai-docs/src/index.md": "# Docs\n",
        "ai-docs/test/examples.chain.test.ts": "",
        "packages/sdk/package.json": JSON.stringify({
          name: "@x/sdk",
          files: ["AGENTS.md", "CLAUDE.md", "ai-docs/**/*"]
        }),
        "packages/sdk/ai-docs/src/removed.md": ""
      })

      yield* copyAiDocs({ root, dir: "packages/sdk" })

      const exists = (file: string) => fs.exists(path.join(root, "packages/sdk", file))
      assert.strictEqual(yield* fs.readFileString(path.join(root, "packages/sdk/AGENTS.md")), "# Docs\n")
      assert.strictEqual(yield* fs.readFileString(path.join(root, "packages/sdk/CLAUDE.md")), "# Docs\n")
      assert.isTrue(yield* exists("ai-docs/README.md"))
      assert.isTrue(yield* exists("ai-docs/src/index.md"))
      assert.isFalse(yield* exists("ai-docs/src/removed.md"))
      assert.isFalse(yield* exists("ai-docs/package.json"))
      assert.isFalse(yield* exists("ai-docs/test"))
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("fails when the package's files would not publish the copies", () =>
    Effect.gen(function*() {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "copy-ai-docs-" })
      yield* writeTree(root, {
        "ai-docs/LLMS.md": "# Docs\n",
        "packages/sdk/package.json": JSON.stringify({ name: "@x/sdk", files: ["AGENTS.md"] })
      })

      const error = yield* Effect.flip(copyAiDocs({ root, dir: "packages/sdk" }))

      assert.strictEqual(error._tag, "CheckFailed")
      assert.isFalse(yield* fs.exists(`${root}/packages/sdk/AGENTS.md`))
    }).pipe(Effect.provide(NodeServices.layer)))
})
