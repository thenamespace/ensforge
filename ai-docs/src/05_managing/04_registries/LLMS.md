# Registries

On ENSv2, a name's subnames live in a registry of their own, its subregistry. These functions describe and change it.

- `Registry.get` describes a registry, by address or as a name's subregistry: its `kind`, implementation and `build`,
  parent and canonical name, metadata URI, whether it is `emancipated`, and whether it can be upgraded. It answers
  `null` for a name without a subregistry.
- `Registry.deploy` deploys a UserRegistry. `attachTo` makes it a name's subregistry in the same plan. `emancipated`
  leaves the owner without the roles that take subnames back. A name with a subregistry fails with `NameError`
  (`SubregistryExists`) unless `replace`.
- `Registry.attach` makes a registry a name's subregistry, or detaches it with `registry: null`. One registry may sit
  under several names; only the parent it records is canonical.
- `Registry.setUri` sets the ERC-1155 metadata URI of the registry's tokens. It needs the root `setUri` role.
- `Registry.upgrade` moves a registry to the deployment's latest implementation. It needs the root `upgrade` role, and
  an implementation that accepts the current one: otherwise `InputError` (`UpgradeNotApproved`).
- `Registry.replace` copies a name's subnames to a new UserRegistry on the latest implementation, then switches the
  name to it. Use it for a registry that cannot be upgraded or trusted. It needs an indexer to list the subnames.
  `registry` finishes an interrupted one, unless that registry still gives a role revoked since.

## Describing a name's registry

Read the ENSv2 registry that holds a name's subnames: its kind, its
canonical name, whether subnames are safe from its owner, and whether it can
be upgraded.

```ts
import { type Ensforge, Name, Registry } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Whether the name's owner may upgrade the registry is part of the answer.
  const { owner } = await Name.get(ens, { name })

  // `null` when the name has no subregistry, such as an ENSv1 name.
  const registry = await Registry.get(ens, { name, account: owner ?? undefined })
  if (registry === null) return null

  return {
    address: registry.address,
    // `"user"` for a registry from `Registry.deploy`, `"wrapper"` for a name
    // migrated from the NameWrapper.
    kind: registry.kind,
    canonicalName: registry.canonicalName,
    // No root role holder can take the subnames back.
    emancipated: registry.emancipated,
    // `"latest"`, `"earlier"`, `"untrusted"` or `"unlisted"`.
    build: registry.build,
    // Why an upgrade cannot happen: `"up-to-date"`, `"not-approved"`,
    // `"unauthorized"` or `"not-upgradeable"`.
    upgradeBlocker: registry.upgrade.blocker
  }
}
```

## More examples

- **[Attaching a registry to a name](./20_attach-registry.ts)**:
  Make a registry that already exists the subregistry of a name, such as one
  deployed and set up before the name was registered. Attach one registry
  under a second name to share its subnames between both.
- **[Giving a name a registry for its subnames](./30_deploy-registry.ts)**:
  Deploy an ENSv2 UserRegistry and make it the name's subregistry, in one
  plan. Its subnames are then registered in it.
- **[Keeping a registry current](./40_keep-registry-current.ts)**:
  Upgrade a name's registry to the deployment's latest implementation when it
  can be upgraded, and move its subnames to a new registry when it cannot be
  trusted.
- **[Setting the metadata of a registry's tokens](./50_set-registry-uri.ts)**:
  Set the ERC-1155 metadata URI wallets and marketplaces read for the
  subnames a registry holds.
