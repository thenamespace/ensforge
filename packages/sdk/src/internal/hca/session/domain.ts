import * as HcaSessionTypes from "@ensforge/contracts/HcaSession"
import type { TypedDataDefinition } from "viem"

import type * as HcaSession from "../../../HcaSession.ts"
import type { HcaContracts } from "../deployment.ts"

/**
 * The typed data an owner signs to approve `sessions` under the deployment's session domain (D3), and the label of
 * the domain it holds.
 *
 * **Details**
 *
 * The label is read back from the domain in the typed data, not copied from the deployment, so a stored session
 * always names the domain its signature is valid under (L42).
 *
 * @internal
 */
export const approval = (
  contracts: HcaContracts,
  sessions: ReadonlyArray<{ readonly chainId: number; readonly session: HcaSessionTypes.SignedSession }>
): {
  readonly typedData: TypedDataDefinition<typeof HcaSessionTypes.types, "MultiChainSession">
  readonly signingDomain: HcaSession.SigningDomain
} => {
  const typedData = HcaSessionTypes.typedData({ domain: contracts.sessionDomain, sessions })

  return {
    typedData,
    signingDomain: typedData.domain.name === HcaSessionTypes.domains.hca.name ? "hca" : "smart-session"
  }
}
