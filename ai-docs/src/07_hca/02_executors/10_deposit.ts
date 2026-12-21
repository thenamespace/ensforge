/**
 * @title Funding the HCA's EntryPoint deposit
 *
 * A bundler without a paymaster takes the gas of each UserOperation from the
 * HCA's deposit on the ERC-4337 EntryPoint. Read it, and top it up from the
 * owner when it runs low.
 */
import { type Ensforge, Hca, Name, Write } from "@ensforge/sdk"
import { parseEther } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // In wei. The EntryPoint keeps deposits for any address, so an HCA that is
  // not deployed yet can have one.
  const deposit = await Hca.getDeposit(ens, { owner })

  const target = parseEther("0.01")
  if (deposit >= target) return { deposit, topUp: null }

  // The owner sends the deposit itself. Send it with
  // `Write.send(ens, Hca.addDeposit({ amount }))`; the plan shows the call and
  // its value. `Hca.withdrawDeposit({ to, amount })` takes it back, as an
  // execution of the HCA.
  const plan = await Write.prepare(ens, Hca.addDeposit({ amount: target - deposit }), { account: owner })

  return { deposit, topUp: plan.calls[0]?.value ?? null }
}
