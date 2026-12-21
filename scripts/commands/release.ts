import * as Command from "effect/cli/Command"

import { releaseCheck } from "./releaseCheck.ts"
import { releaseSmoke } from "./releaseSmoke.ts"
import { stripInternal } from "./stripInternal.ts"

export const releaseCommand = Command.make("release").pipe(
  Command.withDescription("Prepare the publish build, check the packed tarballs and smoke-test the released packages"),
  Command.withSubcommands([releaseCheck, releaseSmoke, stripInternal])
)
