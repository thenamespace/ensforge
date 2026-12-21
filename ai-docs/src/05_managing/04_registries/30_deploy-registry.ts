/**
 * @title Giving a name a registry for its subnames
 *
 * Deploy an ENSv2 UserRegistry and make it the name's subregistry, in one
 * plan. Its subnames are then registered in it.
 */
import { type Ensforge, Registry, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Registry.deploy({
    attachTo: name,
    // The owner keeps none of the roles that take subnames back, so the
    // subnames are safe from it.
    emancipated: true
  })

  // A name that has a subregistry already fails with a `NameError`
  // (`SubregistryExists`) unless `replace: true`.
  const { value } = await Write.send(ens, write)

  return value.registry
}
