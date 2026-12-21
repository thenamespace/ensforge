/**
 * @title Reading an account's roles
 *
 * Read the ENSv2 roles an account holds on a name's token and at its
 * resolver's root, as role names.
 */
import { type Ensforge, Name, Role } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) return null

  const [token, resolver] = await Promise.all([
    // The roles on the name's token in the registry that holds it. They
    // include the account's roles at the registry's root.
    Role.get(ens, { account: owner, target: "registry", name }),
    // The root roles of the name's PermissionedResolver, which apply to every
    // name on it.
    Role.get(ens, { account: owner, target: "resolver", name, root: true })
  ])

  return {
    // Names from the registry's table, such as `"setResolver"`.
    token: token.names,
    // The roles it may grant and revoke.
    tokenAdmin: token.admin,
    // Bitmaps work with the `Role` helpers too.
    canSetText: Role.has(resolver.roles, "setText", "resolver")
  }
}
