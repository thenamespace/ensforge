/**
 * @title Checking an HCA upgrade and its governance
 *
 * An HCA upgrades only to an implementation the upgrade set approves. Read who
 * governs the HCA contracts, and whether an upgrade is allowed, before asking
 * the owner to sign one.
 */
import { type Ensforge, Hca, HcaGovernance, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  const account = await Hca.get(ens, { owner })

  // The implementation the deployment's HCAs start with. In an app, this is
  // the implementation the user is offered.
  const implementation = account.initialImplementation

  // The factory's owner and the upgrade set, and whether new HCAs deploy with
  // the implementation and existing ones may upgrade to it.
  const governance = await HcaGovernance.get(ens, { implementation })

  // `reason` is `"approved"`, `"not-approved"`, `"same"` when the HCA runs it
  // already, or `null` when the HCA is not deployed. `Hca.upgrade` checks the
  // same thing and rejects with `HcaError` (`HcaUpgradeNotAllowed`) before
  // anything is sent.
  const upgrade = await Hca.getUpgrade(ens, { owner, implementation })

  return {
    factoryOwner: governance.owner,
    upgradeSet: governance.upgradeSet,
    deploymentApproved: governance.deploymentApproved,
    upgrade
  }
}
