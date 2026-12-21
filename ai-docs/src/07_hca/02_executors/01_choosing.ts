/**
 * @title Choosing who runs the HCA's executions
 *
 * An executor delivers the HCA's executions: the owner's wallet by default, or
 * an ERC-4337 bundler such as Pimlico, so the owner signs instead of sending a
 * transaction and needs no native gas.
 */
import { type Ensforge, Hca, HcaExecutor, Name, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // Pimlico when the app has a key, the owner's wallet otherwise. Without
  // `sponsor`, the HCA pays gas from its EntryPoint deposit or its balance, so
  // no sponsorship policy is needed. `sponsor: true` uses Pimlico's paymaster.
  const apiKey = process.env["PIMLICO_API_KEY"]
  const executor = apiKey === undefined ? HcaExecutor.owner() : HcaExecutor.pimlico({ apiKey })

  // Without a session, the route uses the first executor in the list: it never
  // falls back to the next one when a send fails.
  const via = Hca.route({ executors: [executor] })
  const plan = await Write.prepare(ens, Hca.execute({ calls: [{ to: owner, data: "0x", value: 0n }] }), {
    account: owner,
    via
  })

  return {
    executor: executor.id,
    // What the executor can do besides running the owner's executions.
    capabilities: executor.capabilities,
    account: plan.account
  }
}
