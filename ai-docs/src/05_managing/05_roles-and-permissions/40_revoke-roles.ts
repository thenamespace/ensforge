/**
 * @title Revoking a role safely
 *
 * Prepare a revocation, read its warnings, and send it only when it locks no
 * one out.
 */
import { type Ensforge, Role, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Role.revoke({
    target: "registry",
    name,
    holder: "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
    roles: ["setResolver"]
  })

  // Preparing plans the write against current state without sending it.
  const plan = await Write.prepare(ens, write)

  // `ROLE_ADMIN_LOCKOUT`: the holder is the last one of an admin role and no
  // root holder has it. Revoking an admin role on a token cannot be undone.
  if (plan.warnings.some((warning) => warning.code === "ROLE_ADMIN_LOCKOUT")) return null

  const { hash } = await Write.send(ens, plan)

  return hash
}
