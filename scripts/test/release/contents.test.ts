import { assert, describe, it } from "@effect/vitest"

import { contentProblems } from "../../release/contents.ts"

const complete = [
  "package.json",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  "AGENTS.md",
  "CLAUDE.md",
  "ai-docs/README.md",
  "ai-docs/src/index.md",
  "ai-docs/src/12_testing/01_devnet.md",
  "dist/Name.js",
  "dist/Name.js.map",
  "src/Name.ts"
]

describe("contentProblems", () => {
  it("accepts a package with its required files, AI docs and the sources its maps name", () => {
    assert.deepStrictEqual(
      contentProblems("pkg", complete, new Map([["dist/Name.js.map", ["../src/Name.ts"]]]), { viem: "^2.57.0" }),
      []
    )
  })

  it("names each missing required file", () => {
    const files = complete.filter((file) => file !== "CHANGELOG.md" && file !== "AGENTS.md")

    assert.deepStrictEqual(contentProblems("pkg", files, new Map(), {}), [
      "pkg: CHANGELOG.md is missing",
      "pkg: AGENTS.md is missing"
    ])
  })

  it("refuses secrets, build caches, dependencies and tests", () => {
    const files = [
      ...complete,
      ".env.local",
      "tsconfig.tsbuildinfo",
      "node_modules/viem/package.json",
      "test/fixture.json",
      "dist/Name.test.js"
    ]

    assert.deepStrictEqual(contentProblems("pkg", files, new Map(), {}), [
      "pkg: .env.local must not be published",
      "pkg: tsconfig.tsbuildinfo must not be published",
      "pkg: node_modules/viem/package.json must not be published",
      "pkg: test/fixture.json must not be published",
      "pkg: dist/Name.test.js must not be published"
    ])
  })

  it("names a source map source the package does not ship", () => {
    assert.deepStrictEqual(contentProblems("pkg", complete, new Map([["dist/Name.js.map", ["../src/Gone.ts"]]]), {}), [
      "pkg: dist/Name.js.map names ../src/Gone.ts, which is not shipped"
    ])
  })

  it("refuses pnpm-only dependency ranges", () => {
    assert.deepStrictEqual(
      contentProblems("pkg", complete, new Map(), { "@ensforge/contracts": "workspace:^", viem: "catalog:" }),
      [
        "pkg: @ensforge/contracts@workspace:^ cannot be installed from npm",
        "pkg: viem@catalog: cannot be installed from npm"
      ]
    )
  })
})
