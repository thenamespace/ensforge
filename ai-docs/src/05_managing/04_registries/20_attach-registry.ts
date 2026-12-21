/**
 * @title Attaching a registry to a name
 *
 * Make a registry that already exists the subregistry of a name, such as one
 * deployed and set up before the name was registered. Attach one registry
 * under a second name to share its subnames between both.
 */
import { type Ensforge, Registry, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // A registry deployed on its own. `Registry.deploy({ attachTo })` deploys
  // and attaches in one plan instead.
  const deployed = await Write.send(ens, Registry.deploy({ emancipated: true }))

  // `name` becomes the registry's canonical parent. To attach a registry under
  // a second name, pass `setParent: false` so the first stays canonical.
  const write = Registry.attach({ name, registry: deployed.value.registry })

  // A name that has a subregistry already fails with a `NameError`
  // (`SubregistryExists`) unless `replace: true`. `registry: null` detaches
  // the subregistry instead.
  const { hash } = await Write.send(ens, write)

  return hash
}
