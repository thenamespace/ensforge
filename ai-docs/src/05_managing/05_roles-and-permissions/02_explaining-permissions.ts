/**
 * @title Explaining who may change a name
 *
 * List every change that applies to a name, the rule behind it, and the
 * accounts that may make it. Use it for a settings screen or a support tool.
 */
import { type Ensforge, Permission } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Without an indexer the holders come from the chain alone: the owner, the
  // manager, the registrant and the account asked about. With one, operators
  // and role holders are listed too.
  const explanation = await Permission.explain(ens, { name })

  return {
    protocol: explanation.protocol,
    wrapped: explanation.wrapped,
    actions: explanation.actions.map((action) => ({
      action: typeof action.action === "string" ? action.action : action.action.record,
      // The rule, in one sentence.
      rule: action.rule,
      // Each holder with why it may act, such as "holds setResolver on the
      // name's token".
      holders: action.holders.map((holder) => `${holder.address} ${holder.reason}`),
      // Why no one may, such as a burned fuse.
      blocked: action.blocked
    }))
  }
}
