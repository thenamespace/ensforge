import * as Command from "effect/cli/Command"

import { stripInternal } from "./stripInternal.ts"

export const releaseCommand = Command.make("release").pipe(
  Command.withDescription("Prepare the publish build"),
  Command.withSubcommands([stripInternal])
)
