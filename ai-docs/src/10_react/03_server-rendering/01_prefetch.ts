/**
 * @title Prefetching on the server
 *
 * Read on the server what the page renders first, then send it to the
 * browser. This runs in a server component, a loader or a route handler.
 */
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
