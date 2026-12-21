/**
 * @title Routing a write through the HCA
 *
 * Pass `via: Hca.route()` to send a write's calls as the signer's HCA. The
 * route rewrites the plan: the HCA becomes its account, and the calls run in
 * `executeByOwner` executions.
 */
import { Ensforge, Hca, Name, Write } from "@ensforge/sdk"
import { getBalance } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // Move the ETH the HCA holds back to its owner. `Hca.execute` makes plain
  // calls from the HCA, in order and atomically; it never delegatecalls.
  const hca = await Hca.predictAddress(ens, { owner })
  const balance = await getBalance(Ensforge.viemClient(ens), { address: hca })
  const write = Hca.execute({ calls: [{ to: owner, data: "0x", value: balance }] })

  // A route is never applied implicitly. Pass the same `via` to
  // `Write.send(ens, write, { via })` to send it; here the plan is prepared to
  // show what the route does. An undeployed HCA is deployed first.
  const via = Hca.route()
  const plan = await Write.prepare(ens, write, { account: owner, via })

  return {
    // The HCA, not the owner: the calls run with the HCA as `msg.sender`.
    account: plan.account,
    steps: plan.steps.map((step) => step.description),
    // `HCA_FUNDING` when tokens move from the owner's wallet to pay for the
    // write, `HCA_WRAPPER_APPROVAL` when the HCA becomes the owner's
    // NameWrapper operator.
    warnings: plan.warnings.map((warning) => warning.code)
  }
}
