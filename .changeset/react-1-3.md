---
"@ensforge/react": minor
---

Rebuild the React hooks on the 1.3.0 sdk. See the [upgrade guide](https://ensforge.com/docs/sdk/from-1-2#react).

- `EnsforgeProvider` takes an `Ensforge` client. Hooks keep their 1.2 names.
- Generic hooks take read definitions instead of actions: `useRead(RecordsReads.getText, { name, key: "url" })`.
  Every sdk read has one, in a module such as `RecordsReads`.
- `useWrite()` sends any write with `send` and `sendAsync`, which replace `mutate` and `mutateAsync`. Named write
  hooks take their sdk constructor's options.
- Read and write results no longer have `result` (`AsyncResult`). A hook's `error` is the sdk's typed error.
- Reads refresh after a write from the plan's touched names and account. Indexer reads wait until the indexer reaches
  the write's block.
- `Prefetch` and ensforge's own `HydrationBoundary` replace `@ensforge/react/server`. `EnsforgeAtom` replaces
  `@ensforge/react/atoms`.
- New hooks: `useInvalidate`, `usePrimaryNames`, `useHeader`, `useWatchName`, `usePreview`,
  `usePermissionExplanation`, `useTypedRecords`, `useReplaceRegistry` and the agent registration hooks.
