import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"

import { repositoryUrl } from "../../commands/reference.ts"
import type { Api, Model } from "../../reference/model.ts"
import { writeReference } from "../../reference/write.ts"

const sources: Record<string, string> = {
  "packages/sdk/src/Records.ts": "/** Records. */\n\nexport const get = 1\n",
  "packages/sdk/src/effect/Records.ts": "export const get = 1\n\nexport const layer = 2\n",
  "packages/sdk/src/ResolverError.ts": "export class RecordNotFound {}\nexport class ResolverError {}\n"
}

const api = (moduleName: string, apiName: string, fields: Partial<Api> = {}): Api => {
  const file = moduleName.includes("effect/")
    ? "packages/sdk/src/effect/Records.ts"
    : moduleName.endsWith("Error")
    ? "packages/sdk/src/ResolverError.ts"
    : "packages/sdk/src/Records.ts"
  const source = sources[file] ?? ""
  const offset = Math.max(0, source.indexOf(` ${apiName.split(".")[0]} `) + 1)

  return {
    kind: "root-declaration",
    moduleName,
    apiName,
    localName: apiName.split(".").at(-1) ?? apiName,
    signature: null,
    parentApiName: null,
    importable: true,
    namespacePath: [],
    source: { file, range: [offset, offset + 1] },
    description: { short: `Short ${apiName}.`, whenToUse: null, details: null, gotchas: null },
    examples: [],
    tags: { category: "reading", since: "1.3.0", stability: "stable", deprecated: null, default: null },
    see: [],
    ...fields
  }
}

const promise = "@ensforge/sdk/Records"
const effect = "@ensforge/sdk/effect/Records"
const errors = "@ensforge/sdk/ResolverError"

const model: Model = {
  inputHash: "hash",
  files: [
    {
      file: "packages/sdk/src/Records.ts",
      moduleJSDoc: {
        raw:
          "/**\n * Reads `{ name }` records. Each read takes a client.\n *\n * @stability stable\n * @since 1.3.0\n */"
      },
      imports: { module: promise, barrel: { type: "namespace", module: "@ensforge/sdk" } }
    },
    {
      file: "packages/sdk/src/effect/Records.ts",
      imports: { module: effect, barrel: { type: "namespace", module: "@ensforge/sdk/effect" } }
    },
    {
      file: "packages/sdk/src/ResolverError.ts",
      moduleJSDoc: { raw: "/**\n * Resolver failures.\n *\n * @since 1.3.0\n */" },
      imports: { module: errors, barrel: { type: "namespace", module: "@ensforge/sdk" } }
    }
  ],
  apis: [
    api(promise, "get", {
      signature: "declare function get(options: { name: string }): Promise<Records>",
      description: { short: "Reads records for a <name>.", whenToUse: "For a profile.", details: null, gotchas: null },
      examples: [{ title: "A profile", body: null, code: "await Records.get(ens) // => { url: null }" }]
    }),
    api(promise, "get", { kind: "namespace", importable: false, namespacePath: ["get"] }),
    api(promise, "get.Parameters", {
      kind: "namespace-declaration",
      importable: false,
      namespacePath: ["get"],
      parentApiName: "get"
    }),
    api(promise, "get.Parameters.strict", {
      kind: "member",
      importable: false,
      parentApiName: "get.Parameters",
      description: { short: "Fail on missing records.", whenToUse: null, details: null, gotchas: null },
      tags: { category: null, since: null, stability: "stable", deprecated: null, default: "false" }
    }),
    api(promise, "Hidden", { importable: false }),
    api(effect, "get", { signature: "declare function get(): Effect.Effect<Records>" }),
    api(effect, "layer", {
      tags: { category: "layers", since: "1.3.0", stability: "stable", deprecated: null, default: null }
    }),
    api(errors, "ResolverError", {
      tags: { category: "errors", since: "1.3.0", stability: "stable", deprecated: null, default: null }
    }),
    api(errors, "RecordNotFound", {
      tags: { category: "errors", since: "1.3.0", stability: "stable", deprecated: null, default: null }
    })
  ]
}

const generateFrom = Effect.fnUntraced(function*(model: Model) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "reference-" })
  for (const [file, content] of Object.entries(sources)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true })
    yield* fs.writeFileString(path.join(root, file), content)
  }
  yield* fs.makeDirectory(path.join(root, "ai-docs/reference/sdk"), { recursive: true })
  yield* fs.writeFileString(path.join(root, "ai-docs/reference/sdk/Removed.md"), "stale")

  const summary = yield* writeReference({ root, model, repository: "https://github.com/owner/repo" })
  const read = (file: string) => fs.readFileString(path.join(root, file))

  return { summary, read, exists: (file: string) => fs.exists(path.join(root, file)) }
})

const generate = generateFrom(model)

describe("writeReference", () => {
  it.effect("puts an sdk module's Promise and Effect APIs on one page, in tabs, with its types under its functions, under a one-sentence meta description", () =>
    Effect.gen(function*() {
      const { read, summary } = yield* generate

      const page = yield* read("apps/docs/.generated/reference/sdk/Records.mdx")

      assert.deepStrictEqual(summary, { pages: [["sdk", 2]], apis: 4 })
      assert.include(page, "---\ntitle: Records\ndescription: \"Reads `{ name }` records.\"\n---")
      assert.include(
        page,
        "import { Records } from \"@ensforge/sdk\"\nimport { Records } from \"@ensforge/sdk/effect\""
      )
      assert.include(
        page,
        "<Tabs items={[\"Promise\", \"Effect\"]}>\n\n<Tab value=\"Promise\">\n\nReads records for a \\<name>."
      )
      assert.include(page, "**When to use**\n\nFor a profile.")
      assert.include(page, "```ts\nawait Records.get(ens) // => { url: null }\n```")
      assert.include(page, "#### get.Parameters")
      assert.include(page, "- `strict`: Fail on missing records. Default: `false`.")
      assert.include(page, "[Source](https://github.com/owner/repo/blob/main/packages/sdk/src/Records.ts#L3)")
      assert.include(page, "<Tab value=\"Effect\">\n\nShort get.")
      assert.include(page, "## Layers\n\n### layer\n\nSince 1.3.0. Stability: stable.\n\nOnly in the Effect API.")
      assert.notInclude(page, "Hidden")
      assert.isBelow(page.indexOf("## Layers"), page.indexOf("## Reading"))
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("shows a Promise description once, above the tabs, when the Effect TSDoc only points at it", () =>
    Effect.gen(function*() {
      const pointing: Model = {
        ...model,
        apis: model.apis.map((entry) =>
          entry.moduleName === effect && entry.apiName === "get"
            ? {
              ...entry,
              description: {
                short: "Reads records; see `Records.get` in the Promise API.",
                whenToUse: null,
                details: null,
                gotchas: null
              }
            }
            : entry
        )
      }
      const { read } = yield* generateFrom(pointing)

      const page = yield* read("apps/docs/.generated/reference/sdk/Records.mdx")

      assert.strictEqual(page.split("Reads records for a \\<name>.").length, 2)
      assert.isBelow(page.indexOf("Reads records for a \\<name>."), page.indexOf("<Tabs"))
      assert.include(page, "<Tab value=\"Effect\">\n\nAn `Effect` that needs the `Ensforge` service")
      assert.notInclude(page, "in the Promise API.")
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("writes Markdown without MDX, lists an error's reasons, and replaces the previous output", () =>
    Effect.gen(function*() {
      const { exists, read } = yield* generate

      const markdown = yield* read("ai-docs/reference/sdk/Records.md")
      const error = yield* read("apps/docs/.generated/reference/sdk/ResolverError.mdx")
      const readme = yield* read("ai-docs/reference/README.md")

      assert.notInclude(markdown, "<Tab")
      assert.include(markdown, "# @ensforge/sdk/Records\n\nReads `{ name }` records.")
      assert.include(markdown, "**Promise API**\n\nReads records for a <name>.")
      assert.include(error, "## Reasons\n\n- [`RecordNotFound`](#recordnotfound): Short RecordNotFound.")
      assert.isBelow(error.indexOf("### ResolverError"), error.indexOf("### RecordNotFound"))
      assert.include(
        readme,
        "- [`@ensforge/sdk/Records`](sdk/Records.md): Reads `{ name }` records. Each read takes a client. Stability: stable."
      )
      assert.isFalse(yield* exists("ai-docs/reference/sdk/Removed.md"))
    }).pipe(Effect.provide(NodeServices.layer)))

  it.effect("orders the sidebar by domain with errors last, and links each package from the top index", () =>
    Effect.gen(function*() {
      const { read } = yield* generate

      const meta = JSON.parse(yield* read("apps/docs/.generated/reference/sdk/meta.json"))
      const top = JSON.parse(yield* read("apps/docs/.generated/reference/meta.json"))

      assert.deepStrictEqual(meta.pages, [
        "index",
        "---Names and records---",
        "Records",
        "---Errors---",
        "ResolverError"
      ])
      assert.deepStrictEqual(top.pages, ["index", "sdk"])
    }).pipe(Effect.provide(NodeServices.layer)))
})

describe("repositoryUrl", () => {
  it("turns an SSH or HTTPS GitHub remote into the repository's web URL", () => {
    assert.strictEqual(repositoryUrl("git@github.com:owner/repo.git\n"), "https://github.com/owner/repo")
    assert.strictEqual(repositoryUrl("https://github.com/owner/repo.git"), "https://github.com/owner/repo")
  })
})
