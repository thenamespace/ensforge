# Server rendering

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

## Prefetching on the server

Read on the server what the page renders first, then send it to the
browser. This runs in a server component, a loader or a route handler.

```ts
import { NameReads, Prefetch, RecordsReads } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // One prefetch per request.
  const prefetch = Prefetch.make()

  // The same read definitions and options the page's hooks use: `useName`
  // reads `NameReads.get`, and `useRecords` reads `RecordsReads.get`.
  await Promise.all([
    Prefetch.read(prefetch, ens, NameReads.get, { name }),
    Prefetch.read(prefetch, ens, RecordsReads.get, { name, texts: ["description", "url"], addresses: ["eth"] })
  ])

  // Plain JSON: bigints and bytes are tagged, and entries have no `undefined`
  // fields, so the state passes through server component props, loaders and
  // `getServerSideProps`. Pass it to `<HydrationBoundary state={state}>`.
  return Prefetch.dehydrate(prefetch)
}
```

## More examples

- **[Rendering prefetched reads](./10_hydrate.ts)**:
  An async server component prefetches, then renders the client components
  inside a `HydrationBoundary`. Hooks below it render the prefetched values on
  the server and while the browser hydrates, so both render the same HTML.
