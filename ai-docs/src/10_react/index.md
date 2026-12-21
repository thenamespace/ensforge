## Using ensforge with React

`@ensforge/react` has React hooks over the sdk's reads and writes. Install it with the sdk and its peers:

```sh
pnpm add @ensforge/react @ensforge/sdk effect viem react
```

Wrap the app in `EnsforgeProvider` with an `Ensforge` client. Hooks below it read and write with that client, share
one cache of reads, and refresh reads after writes. A hook takes the options of the sdk function it mirrors:
`useRecords` takes the options of `Records.get`, and `useSetRecords` sends the options of `Records.set`.

- Read hooks return `data`, `error`, `status`, `isLoading`, `isRefreshing` and `refresh`.
- Write hooks return `send`, `sendAsync`, `status`, `isPending`, `data`, `error`, `steps` and `reset`.
- `error` is the sdk's typed error, the value its Promise API rejects with.
- For a wagmi app, make the client with `fromConfig(config)` from `@ensforge/sdk/Wagmi`. It follows the
  connected wallet and account.
- Hooks need React 19. Hook modules are client modules (`"use client"`); `Prefetch` and the `*Reads` definitions have
  no React code and run on the server.
