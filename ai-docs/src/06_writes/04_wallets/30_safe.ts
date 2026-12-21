/**
 * @title Sending from a Safe
 *
 * From a Safe, the wallet answers with a Safe transaction the owners sign,
 * not a transaction. ensforge reports the step as awaiting signatures and
 * follows the Safe until an owner executes it.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const awaiting: Array<{ readonly safeTxHash: string; readonly threshold: number }> = []

  const result = await Write.send(ens, Records.set({ name, texts: { url: "https://example.com" } }), {
    onStep: (event) => {
      // Show the owners what to sign, and how many must sign.
      if (event.status === "awaiting-signatures" && event.safeTxHash !== undefined) {
        awaiting.push({ safeTxHash: event.safeTxHash, threshold: event.threshold ?? 1 })
      }
    },
    // How long to wait for the owners to sign and execute each Safe
    // transaction. A send that times out fails with `ChainError`
    // (`ReceiptTimeout`), and `Write.resume` waits for the same Safe
    // transaction again instead of proposing it twice.
    safeTimeout: 3 * 24 * 60 * 60 * 1000
  })

  // The hash of the transaction that executed the Safe transaction.
  return { awaiting, hash: result.hash }
}
