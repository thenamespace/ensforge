# Roles and permissions

`Permission` answers who may change a name and its records, with the rules every write runs before signing. `Role`
reads and changes the roles of ENSv2 registries and PermissionedResolvers.

- `Permission.check` answers one operation for one account: `allowed: true` with `via` (`"owner"`, `"operator"`,
  `"approved"`, `"delegate"` or `"roles"`), or `allowed: false` with the `AuthorizationError` a write would fail
  with. `Permission.get` answers every operation at once. Both need `account` on a client without a signer.
- `Permission.explain` lists every action that applies to a name, its rule, and the accounts that may perform it.
  With an indexer, operators and role holders are listed too.
- `Role.get` reads an account's roles on a name's token or at a contract's root, as role names. `Role.from`,
  `Role.has` and `Role.toNames` convert between names and bitmaps. Registry and resolver roles share bits, so each
  takes the target whose table it reads.
- `Role.grant` and `Role.revoke` change roles. The signer needs each role's admin role: otherwise
  `AuthorizationError` (`CannotGrantRoles`). A change that gives the name's token a new id warns
  `TOKEN_ID_REGENERATED`; a revoke that leaves an admin role without holders warns `ROLE_ADMIN_LOCKOUT`.
- An operator acts with the owner's roles. `Role.revoke` does not take those away: revoke the approval with
  `Approval.setOperator`.
- `Permission.setRecordAccess` gives an account access to some records on any resolver: setter roles on a
  PermissionedResolver, or a delegate on a PublicResolver. Access wider than the records named needs
  `allowScopeWidening: true`.
- PermissionedResolver roles are not per name: a role on the `url` key covers `url` for every name on that resolver.

## Checking what an account may change

Ask whether an account may change one thing on a name before offering the
action. The answer runs the rules the writes run, so a write refused before
signing fails with the same reason.

```ts
import { type Ensforge, Name, Permission } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // In an app, the connected account. Here, the name's owner.
  const { owner } = await Name.get(ens, { name })
  if (owner === null) return null

  const [url, transfer, summary] = await Promise.all([
    // One record on the name's resolver.
    Permission.check(ens, { name, account: owner, operation: { record: "text", key: "url" } }),
    // One change to the name itself.
    Permission.check(ens, { name, account: owner, operation: "transfer" }),
    // Every operation at once, with the records asked for.
    Permission.get(ens, { name, account: owner, records: { texts: ["avatar"], addresses: ["eth"] } })
  ])

  return {
    // `via` says why: `"owner"`, `"operator"`, `"approved"`, `"delegate"` or
    // `"roles"`. A refusal carries the `AuthorizationError` the write would
    // fail with, or a `detail` when the change cannot happen for another
    // reason.
    url: url.allowed === true ? url.via : url.allowed === false ? url.error?.reason._tag ?? url.detail : "unknown",
    transfer: transfer.allowed,
    canSetResolver: summary.can.setResolver,
    avatar: summary.records?.texts?.avatar ?? null
  }
}
```

## Explaining who may change a name

List every change that applies to a name, the rule behind it, and the
accounts that may make it. Use it for a settings screen or a support tool.

```ts
import { type Ensforge, Permission } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Without an indexer the holders come from the chain alone: the owner, the
  // manager, the registrant and the account asked about. With one, operators
  // and role holders are listed too.
  const explanation = await Permission.explain(ens, { name })

  return {
    protocol: explanation.protocol,
    wrapped: explanation.wrapped,
    actions: explanation.actions.map((action) => ({
      action: typeof action.action === "string" ? action.action : action.action.record,
      // The rule, in one sentence.
      rule: action.rule,
      // Each holder with why it may act, such as "holds setResolver on the
      // name's token".
      holders: action.holders.map((holder) => `${holder.address} ${holder.reason}`),
      // Why no one may, such as a burned fuse.
      blocked: action.blocked
    }))
  }
}
```

## Reading an account's roles

Read the ENSv2 roles an account holds on a name's token and at its
resolver's root, as role names.

```ts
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
```

## More examples

- **[Letting a collaborator write one record](./20_grant-record-access.ts)**:
  Give another account access to some of a name's records, whatever resolver
  the name uses: roles on a PermissionedResolver, a delegate on a
  PublicResolver.
- **[Letting a collaborator change a name](./30_grant-roles.ts)**:
  Grant another account roles on an ENSv2 name, such as the one that sets its
  resolver. The signer needs the admin role of each role it grants.
- **[Revoking a role safely](./40_revoke-roles.ts)**:
  Prepare a revocation, read its warnings, and send it only when it locks no
  one out.
