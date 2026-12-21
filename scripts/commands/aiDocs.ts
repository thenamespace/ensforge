import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import { copyAiDocs } from "../aiDocs/copy.ts"
import { generate } from "../aiDocs/generate.ts"
import { SetupError } from "../errors.ts"
import { publishablePackages } from "../publishable.ts"

/** `ai-docs [--check]`: the root and guide `LLMS.md` files from `ai-docs/src`. */
export const aiDocs = Command.make(
  "ai-docs",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when an LLMS.md differs instead of writing it")
    )
  },
  ({ check }) => generate({ aiDocs: "ai-docs", check })
).pipe(Command.withDescription("Generate ai-docs/LLMS.md and the guides' LLMS.md from ai-docs/src"))

/** `copy-ai-docs [--dir packages/<name>]`: one package, as its build runs it, or every publishable package. */
export const copyAiDocsCommand = Command.make(
  "copy-ai-docs",
  {
    dir: Flag.String("dir").pipe(
      Flag.optional,
      Flag.withDescription("One package directory, relative to the repository root (default: every public package)")
    )
  },
  ({ dir }) =>
    Effect.gen(function*() {
      const root = process.cwd()
      const dirs = Option.isSome(dir)
        ? [dir.value]
        : (yield* publishablePackages(root).pipe(
          Effect.mapError((cause) => SetupError.make({ message: String(cause) }))
        )).map((pkg) => pkg.dir)

      yield* Effect.forEach(dirs, (one) => copyAiDocs({ root, dir: one }), { discard: true })
    })
).pipe(Command.withDescription("Copy ai-docs/LLMS.md as AGENTS.md and CLAUDE.md, and ai-docs/, into the packages"))
