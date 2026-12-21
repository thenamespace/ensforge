/**
 * @title Upgrading a resolver
 *
 * Move a name's PermissionedResolver to the deployment's latest
 * implementation. The upgrade changes the resolver for every name on it.
 */
import { type Ensforge, InputError, Resolver, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  try {
    const { hash } = await Write.send(ens, Resolver.upgrade({ name }))

    return hash
  } catch (error) {
    // `InvalidArgument`: it already runs that implementation.
    // `UpgradeNotApproved`: the implementation does not accept an upgrade
    // from the current one.
    if (InputError.isInputError(error)) return error.reason._tag
    throw error
  }
}
