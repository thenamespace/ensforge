/**
 * @title Explaining who may change a name
 *
 * List each action that applies to a name, the rule behind it and the
 * accounts that may perform it. The rules follow the name's model: the
 * registry, the `.eth` registrar, the NameWrapper, or ENSv2 roles.
 */
import { type Ensforge, Name, Permission } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Ask on behalf of the owner. In an app, pass the connected account.
  const { owner } = await Name.get(ens, { name })

  const explanation = await Permission.explain(ens, { name, account: owner ?? undefined })

  // Without an indexer, holders come from the chain alone: operators and role
  // holders other than `account` are missing.
  return explanation.actions.map(({ account, action, holders, rule }) => ({
    action,
    rule,
    holders: holders.map((holder) => holder.address),
    // Whether `account` may perform it, and why or why not.
    allowed: account?.allowed ?? null,
    reason: account?.reason ?? null
  }))
}
