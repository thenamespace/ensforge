---
title: "Server rendering"
description: "Prefetch reads on the server, send them to the browser, and render them there without reading again."
---

`Prefetch` reads on the server and `HydrationBoundary` loads what it read into the browser's cache. `Prefetch` has no
React code, so server components, loaders and route handlers import it.

- Make one prefetch per request with `Prefetch.make`. A shared prefetch keeps and sends every read it ever made.
- `Prefetch.read(prefetch, client, read, options)` runs a read. It never rejects: a failed read is not sent, and the
  browser reads it again.
- `Prefetch.dehydrate(prefetch)` returns JSON for `<HydrationBoundary state={…}>`, below an `EnsforgeProvider`.
- A hook renders the prefetched value when it uses the same read and options, with a client of the same chain,
  deployment, account, indexer and `blockTag` (`Ensforge.cacheKey`).
- Reads that were not prefetched render as loading on the server and read in the browser. `useSuspenseRead` throws
  on the server for them, so React renders the Suspense fallback there.
- `dehydrate(prefetch, { streaming: true })` also sends reads still loading, as promises. Send that state with a
  serializer that streams promises, such as React server components or TanStack Start, not `JSON.stringify`.
