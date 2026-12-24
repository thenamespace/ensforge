---
"@ensforge/react": patch
"@ensforge/sdk": patch
---

Fix reads that repeated, or answered for another account:

- `useAddress` and `useRecords` no longer read a failing name again without end.
- With a client from `Wagmi.fromConfig`, hooks render again when the wallet switches accounts, and an answer read for one account is never cached for another.
- `usePrepare` plans again when a write changes a name it is about or that name's parent, after a failure too, so the records of a new subname can be sent once the subname exists.
- A `refetchInterval` or `idleTTL` over 24 days no longer fires at once.
- Text records whose keys are addresses in different case no longer share a cached answer.
