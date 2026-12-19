import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Effect from "effect/Effect"

import { Upstream } from "../contracts/fetch.ts"
import { generateAbis } from "../contracts/generate.ts"
import { entries, groups } from "../contracts/sources.ts"

/** `contracts generate [--check]`: the ABIs of `@ensforge/contracts` from `scripts/contracts/sources.ts`. */
const generate = Command.make(
  "generate",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when a committed ABI file differs instead of writing it")
    )
  },
  ({ check }) =>
    generateAbis({
      check,
      out: "packages/contracts/src/abis",
      carried: "scripts/contracts/carried",
      entries,
      groups
    }).pipe(Effect.provide(Upstream.layer(".data/contracts")))
).pipe(Command.withDescription("Generate the ABIs of @ensforge/contracts from pinned upstream records"))

/** `contracts <command>`: the contract data of `@ensforge/contracts`. */
export const contractsCommand = Command.make("contracts").pipe(
  Command.withDescription("Generate and check the contract data of @ensforge/contracts"),
  Command.withSubcommands([generate])
)
