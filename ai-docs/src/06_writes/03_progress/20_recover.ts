/**
 * @title Recovering a send that failed part way
 *
 * A write with several steps can stop after some of them, such as when the
 * user closes the wallet. The error carries the plan's id: read its progress,
 * record a transaction sent outside ensforge, and resume the rest.
 */
import { type Ensforge, EnsforgeError, Records, Write } from "@ensforge/sdk"
import type { Hex } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Transactions the app knows were sent for a step outside ensforge, by step
  // id, such as one a wallet sent but never reported back.
  const sentOutside = new Map<string, Hex>()

  const writes = [
    Records.set({ name, texts: { description: "Builder" } }),
    Records.set({ name, texts: { url: "https://example.com" } })
  ] as const

  try {
    return await Write.send(ens, writes)
  } catch (error) {
    // `planId` is set once the plan was saved, so there is something to resume.
    if (!EnsforgeError.isEnsforgeError(error) || error.planId === undefined) throw error

    const progress = await Write.getProgress(ens, { id: error.planId })
    for (const step of progress.plan.steps) {
      if (progress.submitted[step.id] !== undefined) continue

      // Without this, the step would be sent again. `Write.reconcile` checks
      // that the transaction is from the plan's account or to one of the
      // step's contracts.
      const hash = sentOutside.get(step.id)
      if (hash !== undefined) await Write.reconcile(ens, { id: error.planId, step: step.id, hash })
    }

    // Confirms the submitted steps and sends the others. Asking the user first
    // is up to the app.
    return await Write.resume(ens, { id: error.planId })
  }
}
