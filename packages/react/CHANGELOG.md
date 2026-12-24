# @ensforge/react

## 1.3.1

### Patch Changes

- [#68](https://github.com/thenamespace/ensforge/pull/68) [`5d8b5ed`](https://github.com/thenamespace/ensforge/commit/5d8b5ed5241ff82a76eb46fe66be37e878fa8342) Thanks [@envoy1084](https://github.com/envoy1084)! - Fix hydration of prefetched values that have a field named `~bigint` or `~bytes`, such as a text record a name's owner called that. It failed the page or changed the value.

- [#68](https://github.com/thenamespace/ensforge/pull/68) [`5d8b5ed`](https://github.com/thenamespace/ensforge/commit/5d8b5ed5241ff82a76eb46fe66be37e878fa8342) Thanks [@envoy1084](https://github.com/envoy1084)! - Fix reads that repeated, or answered for another account:
  
  - `useAddress` and `useRecords` no longer read a failing name again without end.
  - With a client from `Wagmi.fromConfig`, hooks render again when the wallet switches accounts, and an answer read for one account is never cached for another.
  - `usePrepare` plans again when a write changes a name it is about or that name's parent, after a failure too, so the records of a new subname can be sent once the subname exists.
  - A `refetchInterval` or `idleTTL` over 24 days no longer fires at once.
  - Text records whose keys are addresses in different case no longer share a cached answer.

- [#68](https://github.com/thenamespace/ensforge/pull/68) [`5d8b5ed`](https://github.com/thenamespace/ensforge/commit/5d8b5ed5241ff82a76eb46fe66be37e878fa8342) Thanks [@envoy1084](https://github.com/envoy1084)! - Fix sends in flight: a write hook keeps showing its send when the provider gets another client, and a send goes on and settles with its own outcome when the provider unmounts. Before, the state went back to `idle`, and the send could fail between two steps.
- Updated dependencies [[`5d8b5ed`](https://github.com/thenamespace/ensforge/commit/5d8b5ed5241ff82a76eb46fe66be37e878fa8342), [`fc15d8e`](https://github.com/thenamespace/ensforge/commit/fc15d8e532e29c8eb64596cbc42348b7ef6f307e), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`e934e20`](https://github.com/thenamespace/ensforge/commit/e934e20ef954e975f2ca71c950435989e9b03ac4), [`e75440b`](https://github.com/thenamespace/ensforge/commit/e75440b92f0afa7eff8717992223c7b472a98f52), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`65e7a75`](https://github.com/thenamespace/ensforge/commit/65e7a75bf14604dc751b49d0916127343464c0ad), [`7336070`](https://github.com/thenamespace/ensforge/commit/73360705a8a76de394377def5d949000a8aaf560), [`df886a2`](https://github.com/thenamespace/ensforge/commit/df886a2dcc794993ab38979440f1e7b22b49d1c8), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`322d465`](https://github.com/thenamespace/ensforge/commit/322d465782ddab1b8b25a05cadf933b6a0fe7b06), [`13c5d34`](https://github.com/thenamespace/ensforge/commit/13c5d34b3cdd251129f17c93cc1dc77b525a43c0), [`6fe75bd`](https://github.com/thenamespace/ensforge/commit/6fe75bdd57d5ac332c8a00f952219619d86102de), [`df886a2`](https://github.com/thenamespace/ensforge/commit/df886a2dcc794993ab38979440f1e7b22b49d1c8)]:
  - @ensforge/sdk@1.3.1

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
