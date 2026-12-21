/**
 * @title Resuming registrations after a restart
 *
 * Continue registrations a closed tab or a crash interrupted. Sends save their
 * progress to the client's `storage`, so give the client a storage that
 * outlives the page, such as `Plan.localStorage()`.
 */
import { type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, _name: string) => {
  // Every plan the signer left pending, most recently changed first.
  const pending = await Write.listProgress(ens, { account: ens.account, status: "pending" })

  const resumed = []
  for (const progress of pending) {
    if (progress.plan.operation !== "Registration.register") continue

    // Resuming confirms the steps that were submitted and sends the rest. The
    // plan keeps its secret, so the reveal matches the commitment it made.
    const result = await Write.resume(ens, progress)
    resumed.push(result.hash)
  }

  return resumed
}
