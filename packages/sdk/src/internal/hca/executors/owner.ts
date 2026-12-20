import type * as HcaExecutor from "../../../HcaExecutor.ts"
import { make } from "./make.ts"

/**
 * The owner's wallet sends each execution as an `executeByOwner` transaction. It has no `send`: the route sends the
 * step from the signer itself (`internal/hca/route.ts`).
 *
 * @internal
 */
export const owner = (): HcaExecutor.HcaExecutor<never> =>
  make<never>({ id: "owner", capabilities: { sessions: false, sponsorship: false, deploys: false } })
