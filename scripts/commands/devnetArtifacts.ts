import * as Command from "effect/cli/Command"
import * as Flag from "effect/cli/Flag"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"

import { Upstream } from "../contracts/fetch.ts"
import { refreshArtifacts } from "../devnetArtifacts/refresh.ts"
import { sources } from "../devnetArtifacts/sources.ts"

/** `devnet-artifacts [--check]`: the contract artifacts the ENS devnet deploys, from `scripts/devnetArtifacts`. */
export const devnetArtifacts = Command.make(
  "devnet-artifacts",
  {
    check: Flag.Boolean("check").pipe(
      Flag.withDefault(false),
      Flag.withDescription("Fail when a committed artifact differs from its source instead of writing it")
    )
  },
  ({ check }) =>
    Effect.gen(function*() {
      const mainnetRpcUrl = yield* Config.option(Config.Redacted("ENSFORGE_MAINNET_RPC_URL")).pipe(
        Effect.map(Option.map(Redacted.value))
      )

      yield* refreshArtifacts({
        check,
        sources,
        contracts: "packages/sdk/test/devnet/contracts",
        artifacts: "packages/sdk/test/devnet/artifacts",
        mainnetRpcUrl
      })
    }).pipe(Effect.provide(Upstream.layer(".data/contracts")))
).pipe(Command.withDescription("Derive the ENS devnet's contract artifacts from their pinned sources"))
