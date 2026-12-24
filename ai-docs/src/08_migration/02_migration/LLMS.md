# Migrating names to ENSv2

The `Migration` module moves ENSv1 `.eth` names to ENSv2 with their resolver, records and subnames.

- `Migration.get(ens, { name })` reads `status` (`eligible`, `blocked`, `migrated` or `not-required`), the
  `blockers`, the `route` and the name's ENSv2 state `after`.
- `Migration.migrate({ names })` is the write. Before signing, it rejects a name that cannot migrate with
  `MigrationError` (`NotEligible`), naming its blockers. An empty `names` or a malformed `owner` or `resolver` fails with
  `InputError`, and a resolver without code with `ResolverError` (`ResolverNotDeployed`).
- `resolver` is `"new"` by default: a new resolver with the name's records copied. `"keep"` keeps the current one.
- Records fail closed. Without an indexer, pass `records`, or `allowIncompleteRecords`; otherwise the write rejects
  with `MigrationError` (`RecordsUnknown`).
- The transfer to ENSv2 cannot be undone. An interrupted migration finishes with `resume: true`.
- The value lists each migrated name with its ENSv2 owner, registry and resolver, and the subnames left behind.

## Checking whether a name can migrate

Read a name's migration status for the account that would migrate it: whether
it can migrate now, what blocks it, and what it becomes on ENSv2.

```ts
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
```

## More examples

- **[Planning a migration](./10_plan.ts)**:
  Prepare a migration to see its steps and warnings before the owner signs.
  Records are copied to the name's new resolver and fail closed: pass the
  profile, or configure an indexer that lists the record keys.
- **[Migrating a name and finishing an interrupted migration](./20_send.ts)**:
  Send the migration with the owner's wallet. Its value lists each migrated
  name with its ENSv2 registry and resolver, and the subnames it left behind.
