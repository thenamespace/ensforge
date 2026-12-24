---
title: "Registries"
description: "Describing an ENSv2 name's subregistry, deploying and attaching one, its token metadata, upgrading and replacing it."
---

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
