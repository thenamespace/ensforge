/**
 * @title Describing a name's registry
 *
 * Read the ENSv2 registry that holds a name's subnames: its kind, its
 * canonical name, whether subnames are safe from its owner, and whether it can
 * be upgraded.
 */
import { type Ensforge, Name, Registry } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Whether the name's owner may upgrade the registry is part of the answer.
  const { owner } = await Name.get(ens, { name })

  // `null` when the name has no subregistry, such as an ENSv1 name.
  const registry = await Registry.get(ens, { name, account: owner ?? undefined })
  if (registry === null) return null

  return {
    address: registry.address,
    // `"user"` for a registry from `Registry.deploy`, `"wrapper"` for a name
    // migrated from the NameWrapper.
    kind: registry.kind,
    canonicalName: registry.canonicalName,
    // No root role holder can take the subnames back.
    emancipated: registry.emancipated,
    // `"latest"`, `"earlier"`, `"untrusted"` or `"unlisted"`.
    build: registry.build,
    // Why an upgrade cannot happen: `"up-to-date"`, `"not-approved"`,
    // `"unauthorized"` or `"not-upgradeable"`.
    upgradeBlocker: registry.upgrade.blocker
  }
}
