import * as Result from "effect/Result"

import type * as Ensforge from "../../Ensforge.ts"
import { clientOf, withReadClient } from "../ensforge/ensforge.ts"

/**
 * The client with its reads at the latest block, whatever its `blockTag`: a write lands on the latest state, so a plan
 * made or previewed against an older block would write over what changed since.
 *
 * @internal
 */
export const latestClient = (ens: Ensforge.Ensforge): Ensforge.Ensforge => {
  if (ens.config.blockTag === "latest") return ens

  // Its own memo: where names live at an older block says nothing about the latest one.
  return Result.match(clientOf(ens, ens.chain.id), {
    onFailure: () => ens,
    onSuccess: (client) =>
      Object.assign(withReadClient(ens, ens.chain.id, client), {
        config: { ...ens.config, blockTag: "latest" as const }
      })
  })
}
