---
"@ensforge/react": minor
---

Add server rendering with `Prefetch` and `HydrationBoundary`, and the `EnsforgeAtom` module.

- `Prefetch.make()` makes the reads of one request. `Prefetch.read(prefetch, client, read, options)` replaces `prefetch(registry, client, action, options)` from `@ensforge/react/server`. It takes no freshness: the server never polls.
- `Prefetch.dehydrate(prefetch, { streaming })` replaces `dehydrate(registry, { streaming })`. It sends no failed reads, defects included, and no `undefined` fields.
- `HydrationBoundary` is ensforge's own component. It takes `Prefetch.DehydratedState`.
- `Prefetch` imports no React code, so server components can import it.
- `EnsforgeAtom` replaces the `@ensforge/react/atoms` entry: `EnsforgeAtom.read` replaces `ensAtom`, `EnsforgeAtom.pages` replaces `ensPagesAtom`, `EnsforgeAtom.write` replaces `ensWriteAtom`, and `EnsforgeAtom.invalidate` replaces `invalidate`. It is unstable, as `effect/reactivity` is.
