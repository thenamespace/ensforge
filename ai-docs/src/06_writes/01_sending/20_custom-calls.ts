/**
 * @title Sending calls ensforge has no function for
 *
 * Wrap contract calls in `Write.fromCalls` to send them through the same
 * pipeline as every ensforge write: simulation, progress, receipts, and
 * reverts decoded against every ENS contract error.
 */
import { Abis } from "@ensforge/contracts"
import { type Ensforge, Name, Write } from "@ensforge/sdk"
import { encodeFunctionData } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner, resolver } = await Name.get(ens, { name })
  if (owner === null || resolver === null) throw new Error(`${name} has no owner or no resolver`)

  // ABIs come from `@ensforge/contracts`. This is a PublicResolver call that
  // `Records.set` would make too; any contract call works the same way.
  const data = encodeFunctionData({
    abi: Abis.v1.publicResolver,
    functionName: "setText",
    args: [Name.namehashUnsafe(name), "com.example.badge", "gold"]
  })

  // The calls are sent in order, as one step. `operation` names the write in
  // its plan, progress and errors; `description` labels the step.
  const write = Write.fromCalls({
    operation: "Badge.award",
    description: `Award a badge to ${name}`,
    calls: [{ to: resolver, data }]
  })

  // A custom write is planned, simulated and sent like any other.
  const simulation = await Write.simulate(ens, write, { account: owner })

  return { operation: simulation.plan.operation, ok: simulation.ok }
}
