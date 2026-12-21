/**
 * @title Resuming writes left pending
 *
 * List the plans an account left pending, such as after a reload in the middle
 * of a registration, and resume each one. Resuming confirms the steps already
 * submitted and sends only the rest.
 */
import { type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge) => {
  // Progress is saved to the client's `storage` after every submission. It
  // survives a reload only when the storage does, such as
  // `Plan.localStorage()` in a browser.
  const pending = await Write.listProgress(ens, { account: ens.account, status: "pending" })

  const resumed = []
  for (const progress of pending) {
    // The steps already submitted are confirmed, not sent again. A plan sent
    // through a route (`via`) resumes only with the same route; without it the
    // call fails with `PlanError` (`PlanRouteRequired`).
    const result = await Write.resume(ens, progress)
    resumed.push({ id: progress.plan.id, operation: progress.plan.operation, hashes: result.hashes })
  }

  return resumed
}
