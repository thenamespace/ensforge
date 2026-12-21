/**
 * @title Checking whether a name can migrate
 *
 * Read a name's migration status for the account that would migrate it: whether
 * it can migrate now, what blocks it, and what it becomes on ENSv2.
 */
import { type Ensforge, Migration, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // `account` is checked as the account that would migrate the name; the
  // client's signer by default.
  const status = await Migration.get(ens, { name, account: owner })

  switch (status.status) {
    case "migrated":
    case "not-required":
      // Already on ENSv2, or never on ENSv1: there is nothing to do.
      return { status: status.status }
    case "blocked":
      // Each blocker says what to fix first, such as `"wrapper-out-of-sync"`
      // (send `Wrapper.sync`) or `"expired"` (renew, or pass `renew`).
      return { status: status.status, blockers: status.blockers }
    case "eligible":
      return {
        status: status.status,
        // How the name moves: `"unwrapped"`, `"wrapped-unlocked"`,
        // `"wrapped-locked"` or `"locked-child"`.
        route: status.route,
        // What the migration does with the resolver: by default a new
        // resolver for the name, with its records copied in.
        resolver: status.resolver.plan,
        // The registry it lands in, and the roles the owner gets there.
        registry: status.after.registry,
        roles: status.after.roles,
        // With an indexer, the record keys and subnames the migration carries
        // over; `null` without one.
        discovered: status.discovered
      }
  }
}
