---
"@ensforge/react": minor
---

Read hooks take a `Read` value instead of an sdk action: `useRead(RecordsReads.getText, { name, key: "url" })`.

- `useRead`, `useReads`, `useSuspenseRead`, `useInfiniteRead`, `ReadErrorResetBoundary` and `useReadErrorReset` keep their 1.2 names and behaviour: shared requests, per-hook freshness, refresh after writes, Suspense and error resets.
- Read results no longer have `result: AsyncResult`. Use `status`, `data` and `error`.
- `useReads` takes `[read, options]` pairs. The `ReadSpec` and `ReadsResult` types are removed.
- `useInfiniteRead` takes a `PageRead`, a read whose options take a `cursor` and whose pages have `items`, `cursor` and `hasMore`. `PageAction` is replaced by `PageRead`, and `InfiniteReadResult` is typed by its items.
- `useInvalidate()` is new. It returns a function that reads every cached read of the given names and accounts again. It replaces calling `invalidate` from `@ensforge/react/atoms`.
- A Suspense read no longer reads a failure again when it mounts again. It waits for an error reset, as it already did before the boundary committed.
