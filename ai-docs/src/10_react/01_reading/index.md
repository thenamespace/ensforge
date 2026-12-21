---
title: "Reading with hooks"
description: "Named read hooks, any read with useRead, Suspense, paged lists and live names."
---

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
