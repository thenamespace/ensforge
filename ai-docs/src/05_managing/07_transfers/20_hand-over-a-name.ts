/**
 * @title Handing over a name completely
 *
 * Transfer an ENSv2 name with everything the sender controls around it: the
 * roles other accounts hold on it are revoked, and the sender's roles on the
 * name's resolver go to the recipient.
 */
import { type Ensforge, Name, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Name.transfer({
    name,
    to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    // Revokes what the sender may revoke first. The holders come from the
    // client's indexer: without one, it fails with a `ConfigError`
    // (`IndexerNotConfigured`).
    delegates: "revoke",
    // Only for a resolver that serves this name alone.
    records: "handover"
  })

  // Prepare first: the plan lists each revocation and grant as its own step.
  const plan = await Write.prepare(ens, write)
  const { hash } = await Write.send(ens, plan)

  return { steps: plan.steps.map((step) => step.description), hash }
}
