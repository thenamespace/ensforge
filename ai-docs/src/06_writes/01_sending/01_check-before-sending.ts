/**
 * @title Checking a write before sending it
 *
 * Make a write, plan it for the account that will sign, then simulate it and
 * estimate its gas. Nothing is signed or sent, so a review screen can show what
 * the write does and what it costs before the wallet prompt.
 */
import { type Ensforge, Name, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Making a write reads nothing and sends nothing. It is a value that says
  // what to change, so it can be kept, compared with `Write.key` or sent later.
  const write = Records.set({ name, texts: { url: "https://example.com" } })

  // The account that signs. Here it is the name's owner; in an app it is the
  // connected wallet's account, which the client passes by default.
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // `Write.prepare` plans the write against current state: it finds the
  // resolver, checks that the account may write to it, and encodes the calls.
  const plan = await Write.prepare(ens, write, { account: owner })

  // Pass the plan, not the write, so these calls check what the wallet will
  // be asked to send. A step that would revert reports why in `error`.
  const simulation = await Write.simulate(ens, plan, { account: owner })
  const estimate = await Write.estimateGas(ens, plan, { account: owner })

  return {
    steps: plan.steps.map((step) => step.description),
    warnings: plan.warnings.map((warning) => warning.code),
    ok: simulation.ok,
    // Gas for every step, with the headroom ensforge sends each call with.
    gas: estimate.gas,
    // Wei the calls send, such as a registration's price.
    value: estimate.value
  }
}
