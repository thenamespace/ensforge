---
"@ensforge/react": minor
---

Send writes from hooks.

- `useWrite()` sends any `Write` value, or several as one plan, with `send` and `sendAsync`. They replace 1.2's `mutate` and `mutateAsync`, and take `Write.send` options such as `via` and `onStep`.
- The state follows the latest send. Each `sendAsync` settles with its own send. `reset` never interrupts a send.
- `steps` lists the latest send's `Write.Event`s. `result` (an `AsyncResult`) is no longer part of the result.
- `usePrepare(write)` plans a write without sending it. It replaces `usePrepare(action, options)` and caches plans by `Write.key`.
- Reads refresh after a send from the plan's `touches`, their parent names and the plan's account. Chain reads refresh at once. Indexer reads refresh once the indexer reports the block. A send that fails after a confirmed step refreshes them too.
- The named write hooks keep their 1.2 names: `useSetRecords`, `useSetResolver`, `useSetPrimaryName`, `useSignClaim`, `useRegister`, `useRenew`, `useTransferName`, `useCreateSubname` and `useMigrate`. Each takes its sdk constructor's options (`Records.set`, `Name.transfer`, `Migration.migrate` and so on). `useSignClaim` sends no transaction and refreshes nothing.
