# Reading with hooks

Read hooks return a `ReadResult`: `data`, `error`, `status`, `isLoading`, `isRefreshing` and `refresh`. Each named
hook, such as `useRecords`, `useAddress`, `useName` or `usePrimaryName`, is a preset of `useRead` over a read
definition from a `*Reads` namespace (`RecordsReads.getText`, `NameReads.get`).

- Components that read the same read with the same options share one request and one cached answer.
- `undefined` options, or `enabled: false`, leave a hook `idle` without reading.
- A write sent through ensforge refreshes the reads of the names and accounts it touched.
- `error` is the sdk's typed error, the value its Promise API rejects with.
- `useSuspenseRead` suspends until the value is there and throws failures to the nearest error boundary.
- `useInfiniteRead` and the list hooks (`useSubnames`, `useNamesForAddress`, `useNameHistory`) load pages from the
  client's indexer.
- `useWatchName` follows a name as blocks arrive.

## Reading a profile

Read the records a profile card shows with the named hooks. Each hook caches
its answer, so other components reading the same records share it.

```ts
import { EnsforgeProvider, useAvatar, usePrimaryName, useRecords } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

const Profile = (props: { readonly name: string }) => {
  // One request for the whole selection. The selection decides the shape of
  // `data`, as it does for `Records.get`.
  const records = useRecords({ name: props.name, texts: ["description", "url"], addresses: ["eth"] })
  // The avatar record as a URL a browser loads, with NFT avatars resolved.
  const avatar = useAvatar({ name: props.name })
  const address = records.data?.addresses.eth
  // `undefined` options keep the hook idle until the address is known.
  const primary = usePrimaryName(address ? { address } : undefined)

  if (records.isLoading) return "Loading"
  if (records.error !== undefined) return records.error.message

  return createElement(
    "article",
    undefined,
    avatar.data ? createElement("img", { src: avatar.data, alt: "" }) : null,
    createElement("h2", undefined, props.name),
    // A record that is not set reads as `null`.
    createElement("p", undefined, records.data?.texts.description ?? "No description"),
    // The primary name of the address the name points to: when it is not the
    // name itself, the profile can say so.
    primary.data !== undefined && primary.data !== props.name
      ? createElement("p", undefined, `The address's primary name is ${primary.data ?? "not set"}`)
      : null
  )
}

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Profile, { name }))
```

## More examples

- **[Reading with any read](./10_any-read.ts)**:
  `useRead` takes a read definition and its options. Use the definitions in
  the `*Reads` namespaces, or make your own with `Read.make` from the sdk's
  Effect functions.
- **[Reading with Suspense](./20_suspense.ts)**:
  `useSuspenseRead` suspends until the value is there, so `data` is never
  `undefined`. Failures throw to the nearest error boundary, and stay cached
  until the boundary resets.
- **[Listing subnames page by page](./30_lists.ts)**:
  The list hooks load pages from the client's indexer. The first page loads on
  mount, and `loadMore` loads the next one.
- **[Following outside changes](./40_live.ts)**:
  Writes sent through ensforge refresh their reads on their own. For changes
  made elsewhere, watch the name with `useWatchName`, or refresh its reads with
  `useInvalidate` when your app learns about the change.
