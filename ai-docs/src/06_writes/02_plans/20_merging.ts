/**
 * @title Sending several writes as one plan
 *
 * Pass an array of writes to plan them in order as one plan, each as if the
 * ones before it had landed, or merge plans prepared before with
 * `Plan.mergeUnsafe`. A wallet with EIP-5792 batching sends the merged steps as
 * one bundle.
 */
import { type Ensforge, Name, Plan, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  const profile = Records.set({ name, texts: { description: "Builder" } })
  const links = Records.set({ name, texts: { url: "https://example.com", "com.github": "example" } })

  // An array of writes is planned in order, as one plan. `Write.send` takes
  // the same array and returns each write's value in a tuple.
  const together = await Write.prepare(ens, [profile, links], { account: owner })

  // Plans prepared separately, such as on different screens, merge into one.
  // They merge as they are: a plan does not see what the others change, so
  // pass writes that depend on each other in one array instead.
  // Step ids get the plan's position (`"0.…"`, `"1.…"`), and the operations
  // are joined with `+`. Plans for different chains or accounts throw
  // `PlanError` (`PlanChainMismatch`, `PlanAccountMismatch`).
  const first = await Write.prepare(ens, profile, { account: owner })
  const second = await Write.prepare(ens, links, { account: owner })
  const merged = Plan.mergeUnsafe([first, second])

  return {
    together: together.steps.map((step) => step.id),
    merged: merged.steps.map((step) => step.id),
    operation: merged.operation
  }
}
