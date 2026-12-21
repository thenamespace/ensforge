import * as Command from "effect/cli/Command"

import { aiDocs, copyAiDocsCommand } from "./commands/aiDocs.ts"
import { apiParity } from "./commands/apiParity.ts"
import { apiSnapshot } from "./commands/apiSnapshot.ts"
import { bundleSize } from "./commands/bundleSize.ts"
import { ciBudget } from "./commands/ciBudget.ts"
import { circular } from "./commands/circular.ts"
import { clean } from "./commands/clean.ts"
import { codegenCommand } from "./commands/codegen.ts"
import { contractsCommand } from "./commands/contracts.ts"
import { coverageLedger } from "./commands/coverageLedger.ts"
import { devnetArtifacts } from "./commands/devnetArtifacts.ts"
import { devnetCapture } from "./commands/devnetCapture.ts"
import { devnetState } from "./commands/devnetState.ts"
import { distTypes } from "./commands/distTypes.ts"
import { lint } from "./commands/lint.ts"
import { networkWatch } from "./commands/networkWatch.ts"
import { openapi } from "./commands/openapi.ts"
import { packCheck } from "./commands/packCheck.ts"
import { reference } from "./commands/reference.ts"
import { releaseCommand } from "./commands/release.ts"
import { testShards } from "./commands/testShards.ts"
import { typeCost } from "./commands/typeCost.ts"

/** `node scripts/bin.ts <command>`: the repository's tooling, run from the repository root. */
export const cli = Command.make("scripts").pipe(
  Command.withDescription("Repository tooling for ensforge, run from the repository root"),
  Command.withSubcommands([
    aiDocs,
    apiParity,
    apiSnapshot,
    bundleSize,
    ciBudget,
    circular,
    clean,
    codegenCommand,
    contractsCommand,
    copyAiDocsCommand,
    coverageLedger,
    devnetArtifacts,
    devnetCapture,
    devnetState,
    distTypes,
    lint,
    networkWatch,
    openapi,
    packCheck,
    reference,
    releaseCommand,
    testShards,
    typeCost
  ])
)
