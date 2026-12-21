/**
 * @title Sending a write and following its steps
 *
 * Send a write with the client's wallet and show each step's progress. The
 * Promise resolves once the receipts arrive, with the write's value, its plan
 * and every transaction hash.
 */
import { type Ensforge, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const events: Array<string> = []

  // `Write.send` plans the write, simulates it, and only then asks the wallet
  // to sign. A write that would revert rejects before the prompt, with the
  // revert explained as a typed error.
  const result = await Write.send(ens, Records.set({ name, texts: { url: "https://example.com" } }), {
    // Called synchronously as each step is submitted and confirmed. Use it to
    // drive a progress display.
    onStep: (event) => events.push(`${event.step.description}: ${event.status}`),
    // Blocks to wait for after the last transaction. `0` resolves as soon as
    // every transaction is submitted; on a chain that mines only when asked,
    // such as a local devnet, more than `1` waits for blocks nobody mines.
    confirmations: 1
  })

  return {
    events,
    // The last transaction, and every transaction in order.
    hash: result.hash,
    hashes: result.hashes,
    // The plan that was sent. Its `touches` lists the names whose cached
    // reads are now out of date.
    touched: result.plan.touches?.names ?? [],
    // `Records.set` has no value of its own; `Registration.register` returns
    // the names it registered, `Hca.deploy` the account's address.
    value: result.value
  }
}
