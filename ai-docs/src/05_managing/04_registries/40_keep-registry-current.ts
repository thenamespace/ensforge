/**
 * @title Keeping a registry current
 *
 * Upgrade a name's registry to the deployment's latest implementation when it
 * can be upgraded, and move its subnames to a new registry when it cannot be
 * trusted.
 */
import { type Ensforge, Registry, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const registry = await Registry.get(ens, { name, account: ens.account, strict: true })

  // The signer holds the root `upgrade` role and the latest implementation
  // accepts the current one.
  if (registry.upgrade.eligible) {
    const { hash } = await Write.send(ens, Registry.upgrade({ name }))

    return { upgraded: hash }
  }

  // An implementation that could have run other code and come back proves
  // nothing about the registry. Copy the subnames to a new registry on the
  // latest implementation. It needs an indexer to list the subnames.
  if (registry.build === "untrusted" || registry.build === "unlisted") {
    const { value } = await Write.send(ens, Registry.replace({ name }))

    return { replacedBy: value.registry }
  }

  return { blocker: registry.upgrade.blocker }
}
