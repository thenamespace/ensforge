---
"@ensforge/react": minor
---

Rebuild `@ensforge/react` on the 1.3.0 sdk. This release adds the provider and read definitions.

- `EnsforgeProvider` takes an `Ensforge` client from `@ensforge/sdk`, `defaults` (a `Freshness`) and `registry`, as in 1.2. `useEnsforge` returns its client.
- `Read.make({ key, run })` defines a read from an sdk Effect function. It replaces 1.2's actions with a `.path`.
- `Read.keyOf(read, client, options)` replaces `readKey`. It keys reads by `Ensforge.cacheKey`, so two accounts never share answers. `optionsKey` is no longer exported.
- `Freshness` is a module: `Freshness.Freshness` replaces the `Freshness` type of `@ensforge/react/atoms`.
- Hook and component modules are exported by name from `@ensforge/react`, and every module from `@ensforge/react/<Module>`. The `./atoms` and `./server` entries are gone.
