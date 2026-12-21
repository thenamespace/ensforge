---
"@ensforge/sdk": minor
---

`Registry.replace` moves an ENSv2 name's subnames to a new UserRegistry on the latest implementation, then makes it the name's subregistry. Use it to leave a registry whose `build` is `untrusted` or `unlisted`.

- It copies the old registry's root roles, and each live subname's owner, expiry, resolver, subregistry and role holders. It moves the subnames' own registries under the new one where the sender may, and warns `SUBREGISTRY_PARENT_UNCHANGED` for the rest.
- It switches the name's subregistry last.
- It needs an indexer to list the subnames and role holders, and reads every value on chain. Role holders that do not add up to the registry's counts fail with `IndexerError` (`IndexerBehind`).
- An interrupted replacement can be finished. `Write.resume` continues it from its saved progress. Without saved progress, pass the registry the first send deployed as `registry`: the plan deploys nothing, copies only what that registry lacks, then switches.
