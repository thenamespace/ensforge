# Subnames

`Subname.create`, `Subname.update` and `Subname.remove` write subnames of a name the signer holds. ensforge picks the
calls for the parent: the ENSv1 registry, the NameWrapper, the parent's ENSv2 subregistry, or the parent's L2.

- On ENSv2 a new subname is registered in the parent's subregistry. A parent without one gets a new UserRegistry in
  the same plan, and subnames created together share it. The subname gets the registration roles, never expires, and gets its own PermissionedResolver
  granting the owner every role, unless `roles`, `expiry` or `resolver` say otherwise.
- `resolver: "parent"` uses the parent's resolver. `owner` creates it for another account. With records on an
  existing resolver, the signer creates it, writes the records, then hands it over.
- `upsert: true` updates a subname that exists instead of failing with `NameError` (`NameNotAvailable`). It refuses the
  zero address as `owner`, and `owner`, `roles` and `emancipate` for an existing ENSv2 subname.
- `Subname.update` changes the owner (ENSv1), the resolver or a later expiry. An ENSv2 subname changes owner only
  through `Name.transfer`, and one that never expires cannot get an expiry.
- `Subname.remove` clears an ENSv1 subname's owner and resolver, or unregisters an ENSv2 subname. With an indexer, an
  ENSv1 subname with subnames of its own fails with `NameError` (`NameHasSubnames`) unless `allowOrphanedSubnames`.
- Celonames, Durin and Namespace subnames fail with `NameError` (`NameExternal`): their namespace's app manages them.

- **[Creating a subname](./20_create-subname.ts)**:
  Create a subname under a name the signer holds, with its records, in one
  write. ensforge picks the contracts for the parent, whether it is on ENSv1,
  wrapped or on ENSv2.
- **[Issuing subnames to users](./30_issue-subnames.ts)**:
  Create subnames for other accounts and send them together. Each user owns
  their subname; the parent's resolver answers for them.
- **[Removing a subname](./40_remove-subname.ts)**:
  Remove a subname as its parent's owner: its owner and resolver are cleared
  on ENSv1, and it is unregistered on ENSv2.
- **[Changing a subname](./50_update-subname.ts)**:
  Point a subname at its parent's resolver, as its parent or as its holder.
  Whatever is left out keeps its value.
