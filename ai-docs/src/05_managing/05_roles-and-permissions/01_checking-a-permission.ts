/**
 * @title Checking what an account may change
 *
 * Ask whether an account may change one thing on a name before offering the
 * action. The answer runs the rules the writes run, so a write refused before
 * signing fails with the same reason.
 */
import { type Ensforge, Name, Permission } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // In an app, the connected account. Here, the name's owner.
  const { owner } = await Name.get(ens, { name })
  if (owner === null) return null

  const [url, transfer, summary] = await Promise.all([
    // One record on the name's resolver.
    Permission.check(ens, { name, account: owner, operation: { record: "text", key: "url" } }),
    // One change to the name itself.
    Permission.check(ens, { name, account: owner, operation: "transfer" }),
    // Every operation at once, with the records asked for.
    Permission.get(ens, { name, account: owner, records: { texts: ["avatar"], addresses: ["eth"] } })
  ])

  return {
    // `via` says why: `"owner"`, `"operator"`, `"approved"`, `"delegate"` or
    // `"roles"`. A refusal carries the `AuthorizationError` the write would
    // fail with, or a `detail` when the change cannot happen for another
    // reason.
    url: url.allowed === true ? url.via : url.allowed === false ? url.error?.reason._tag ?? url.detail : "unknown",
    transfer: transfer.allowed,
    canSetResolver: summary.can.setResolver,
    avatar: summary.records?.texts?.avatar ?? null
  }
}
