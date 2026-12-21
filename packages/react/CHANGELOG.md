# @ensforge/react

## 1.3.0

### Minor Changes

- [#65](https://github.com/thenamespace/ensforge/pull/65) [`67aed8a`](https://github.com/thenamespace/ensforge/commit/67aed8a84285dc4a4d2aa6eb71db5552f8feb04e) Thanks [@envoy1084](https://github.com/envoy1084)! - Rebuild the React hooks on the 1.3.0 sdk. See the [upgrade guide](https://ensforge.com/docs/sdk/from-1-2#react).
  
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

### Patch Changes

- Updated dependencies [[`67aed8a`](https://github.com/thenamespace/ensforge/commit/67aed8a84285dc4a4d2aa6eb71db5552f8feb04e)]:
  - @ensforge/sdk@1.3.0
