import { Abis } from "@ensforge/contracts"
import { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"

import * as Artifact from "../Artifact.ts"
import { sourceInputs } from "../inputs.ts"

/**
 * Canonical singletons ENS calls that devnet's `canonical` module does not place: ERC-6492's
 * UniversalSigValidator, which the reverse registrars call for signatures of accounts not deployed yet.
 *
 * @internal
 */
export const ensCanonical = SetupModule.define()({
  name: "ensCanonical",
  identifier: "ensforge/ensCanonical",
  version: "1",
  inputs: sourceInputs(new URL("./ensCanonical.ts", import.meta.url), new URL("../Artifact.ts", import.meta.url)),
  setup: Effect.fnUntraced(function*(ctx) {
    const universalSigValidator = yield* Artifact.place(ctx, {
      label: "universalSigValidator",
      name: "canonical/UniversalSigValidator",
      abi: Abis.v2.interfaces.universalSignatureValidator
    })

    return { universalSigValidator }
  })
})
