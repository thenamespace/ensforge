/**
 * @title Wrapping a name and burning fuses
 *
 * Wrap an ENSv1 name in the NameWrapper, burning fuses in the same call, and
 * preview the result before the owner signs. A burned fuse cannot be restored
 * until the name expires.
 */
import { type Ensforge, Name, Plan, Wrapper, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // Only a `.eth` second-level name burns fuses while it wraps, and any of
  // them needs `cannotUnwrap` too. Here the resolver is frozen as well.
  const write = Wrapper.wrap({ name, fuses: ["cannotUnwrap", "cannotSetResolver"] })

  // Sending it is `Write.send(ens, write)`. A name that is not a `.eth`
  // second-level name gets a step that approves the NameWrapper in the
  // registry first, when the owner has not.
  const plan = await Write.prepare(ens, write, { account: owner })
  const preview = await Plan.preview(ens, { plan, account: owner })

  return {
    steps: plan.steps.map((step) => step.description),
    // `wrapped` and the burned `fuses`, and `manager` and `registrant`, which
    // a wrapped name reads as `null`: the NameWrapper holds it for its owner.
    changes: preview.changes.map((change) => change.field)
  }
}
