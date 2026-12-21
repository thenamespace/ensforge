/**
 * @title Letting a collaborator change a name
 *
 * Grant another account roles on an ENSv2 name, such as the one that sets its
 * resolver. The signer needs the admin role of each role it grants.
 */
import { type Ensforge, Role, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Role.grant({
    target: "registry",
    name,
    grantee: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    // Names from the registry's table, or a bitmap.
    roles: ["setResolver"]
  })

  // A signer without the admin roles fails with an `AuthorizationError`
  // (`CannotGrantRoles`) before anything is signed. A grant that gives the
  // name's token a new id warns `TOKEN_ID_REGENERATED`.
  const { plan, hash } = await Write.send(ens, write)

  return { hash, warnings: plan.warnings.map((warning) => warning.code) }
}
