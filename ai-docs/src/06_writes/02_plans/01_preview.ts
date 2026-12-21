/**
 * @title Previewing what a write changes
 *
 * Simulate a plan and read every value it would change, before and after,
 * so the user sees the outcome before signing. Nothing is sent.
 */
import { type Ensforge, Name, Plan, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  const plan = await Write.prepare(
    ens,
    Records.set({ name, texts: { url: "https://example.com" }, addresses: { btc: null } }),
    { account: owner }
  )

  // The plan's calls run with `eth_simulateV1` on top of the latest block, and
  // the name is read before and after with the same reads as `Records.get`
  // and `Name.get`. The RPC must support `eth_simulateV1`.
  const preview = await Plan.preview(ens, { plan, account: owner })

  // Only values that differ are listed. `field` says what changed, and the
  // fields next to it say which record: `key` for a text, `coinType` for an
  // address. A removed record's `after` is `null`.
  const changes = preview.changes.map((change) => {
    switch (change.field) {
      case "text":
        return `text ${change.key}: ${change.before} -> ${change.after}`
      case "address":
        return `address ${change.coinType}: ${change.before} -> ${change.after}`
      default:
        return change.field
    }
  })

  return { blockNumber: preview.blockNumber, changes }
}
