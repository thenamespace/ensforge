import { assert, describe, it } from "@effect/vitest"

import { importClosure } from "../../devnetArtifacts/compile.ts"

describe("importClosure", () => {
  it("keeps the sources a root imports through relative paths and the longest matching remapping", () => {
    const content = (...imports: ReadonlyArray<string>) =>
      imports.map((file) => `import {X} from "${file}";`).join("\n")

    const closure = importClosure(
      {
        language: "Solidity",
        sources: {
          "project/src/A.sol": { content: content("./B.sol", "@oz/C.sol") },
          "project/src/B.sol": { content: content("../lib/D.sol") },
          "project/lib/D.sol": { content: "" },
          "project/lib/ens/C.sol": { content: "" },
          "project/lib/oz/C.sol": { content: "" },
          "project/src/Unused.sol": { content: "" }
        },
        settings: { remappings: ["@oz/=project/lib/oz/", "project/src/:@oz/=project/lib/ens/"] }
      },
      ["project/src/A.sol"]
    )

    assert.deepStrictEqual(Object.keys(closure.sources).sort(), [
      "project/lib/D.sol",
      "project/lib/ens/C.sol",
      "project/src/A.sol",
      "project/src/B.sol"
    ])
  })
})
