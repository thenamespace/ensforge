# Changing resolvers

A name's resolver answers for its records. These writes change which resolver that is, and manage ENSv2's
PermissionedResolver.

- `Resolver.set` points a name at a resolver, `"default"` (ENSv1's public resolver, for ENSv1 names), or `null`.
  `records: "keep"` (the default) writes nothing, `"copy"` writes the current records on the new resolver first, and
  `"clear"` deletes the new resolver's records for the name first. Copy and clear go in the same step as the switch.
- A copy reads the keys an indexer lists, or only the common keys without one. When it cannot see every record it
  fails with `InputError` (`RecordsUnknown`) unless `allowIncompleteRecords`. `Resolver.getRecordCopy` shows what it
  would copy, and lists what it cannot write back in `notCopied`.
- `Resolver.deploy` deploys a PermissionedResolver. With `name`, it writes `records` while the resolver initializes
  and points the name at it. The signer, or `owner`, gets every role; `grants` add accounts. The address is in
  `plan.deploys` before sending.
- `Resolver.link` makes a name share another name's record set on the same PermissionedResolver. `to: null` gives it
  an empty record set of its own.
- `Resolver.upgrade` moves a PermissionedResolver to another implementation, the deployment's latest by default. It
  changes the resolver for every name on it.
- An address without code fails with `ResolverError` (`ResolverNotDeployed`) unless `allowNonContract`.

## Previewing a resolver change

Show what a name's resolver is and which records would move with the name
before switching it to another resolver.

```ts
import { type Ensforge, Resolver } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [resolver, copy] = await Promise.all([
    // `null` when nothing serves the name.
    Resolver.get(ens, { name }),
    // What `Resolver.set` with `records: "copy"` would write on the new
    // resolver. Values are read from the resolver itself, never through a
    // gateway.
    Resolver.getRecordCopy(ens, { name })
  ])

  return {
    // Such as `"public-resolver"` or `"permissioned-resolver"`.
    kind: resolver?.kind ?? null,
    // `"owner"` or `"roles"`: who may write records there.
    authorization: resolver?.authorization ?? null,
    copied: Object.keys(copy.records.texts ?? {}),
    // Records the copy leaves behind, such as a public key.
    notCopied: copy.notCopied,
    // `false` without an indexer: only the common keys are read. A copy that
    // is not complete needs `allowIncompleteRecords` to be sent.
    complete: copy.complete
  }
}
```

## More examples

- **[Giving a name a resolver of its own](./20_deploy-resolver.ts)**:
  Deploy an ENSv2 PermissionedResolver with the name's records and point the
  name at it, in one plan. The signer gets every role on the new resolver.
- **[Sharing records between names](./30_link-records.ts)**:
  Make a subname show the same records as its parent. Linked names share one
  record set on their PermissionedResolver: a change to it shows on every
  name linked to it.
- **[Moving a name to another resolver](./40_switch-resolver.ts)**:
  Point a name at another resolver and take its records along. The records
  are written on the new resolver first and the name switches in the same
  step, so it never resolves to an empty profile.
- **[Upgrading a resolver](./50_upgrade-resolver.ts)**:
  Move a name's PermissionedResolver to the deployment's latest
  implementation. The upgrade changes the resolver for every name on it.
