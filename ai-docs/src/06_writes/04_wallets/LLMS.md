# Wallets

A write needs a signer. The client's `wallet` signs on every chain, and `account` selects the signer.

- `wallet` takes a viem wallet client, or a getter for a wallet that connects later. A wallet on another chain is
  asked to switch first, unless `switchChain: false`.
- A local account (`privateKeyToAccount(key)`) as the client's `account` signs on any chain itself, without a wallet.
- `Wagmi.fromConfig(config)` from `@ensforge/sdk/Wagmi` makes a client from a wagmi 3 config. Writes use the wallet
  wagmi has connected when they run.
- With a wallet that sends atomic EIP-5792 bundles, consecutive steps go as one bundle (`mode: "auto"`). `"batch"`
  always bundles, `"sequential"` never does. `paymaster` pays for the bundles through an ERC-7677 paymaster.
  `maxBundleCalls` caps a bundle's calls (10 by default), but never splits one step.
- From a Safe, the step is reported as `awaiting-signatures` with its `safeTxHash` until the owners execute it, for up
  to `safeTimeout`.
- Off-chain writes (ERC-7884) need a signer with a private key. From a Safe or another contract account they fail
  with `WalletError` (`OffchainSignerUnsupported`) before anything is signed. ensforge signs only a message that names
  the resolver and carries the write's own data: anything else fails with `ResolverError` (`ResolverOffchain`).

## Signing with a wallet that connects later

Pass a viem wallet client to sign writes. In a browser the wallet connects
after the client is made, so pass a getter: ensforge calls it on every
write, with the chain the write is sent on.

```ts
import { Ensforge } from "@ensforge/sdk"
import { type Account, type Chain, http, type Transport, type WalletClient } from "viem"
import { mainnet } from "viem/chains"

export const program = async () => {
  // The app sets `wallet` when the user connects, for example to
  // `createWalletClient({ chain: mainnet, transport: custom(window.ethereum) })`.
  const connection: { wallet?: WalletClient<Transport, Chain, Account> } = {}

  const ens = Ensforge.make({
    chain: mainnet,
    // Reads go through the transports.
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) },
    // Called on each write. Until it returns a wallet, writes fail with
    // `WalletError` (`WalletNotConfigured`). A wallet on another chain is asked
    // to switch first, unless `switchChain: false`.
    wallet: () => connection.wallet
  })

  // The signer's address follows the wallet the getter returned last; it is
  // `undefined` before the first write.
  return { chain: ens.chain.id, account: ens.account ?? null, connected: connection.wallet !== undefined }
}
```

## More examples

- **[Batching steps and paying gas with a paymaster](./20_batching.ts)**:
  Send consecutive steps as one EIP-5792 bundle when the wallet supports
  atomic batches, and let an ERC-7677 paymaster pay for them.
- **[Sending from a Safe](./30_safe.ts)**:
  From a Safe, the wallet answers with a Safe transaction the owners sign,
  not a transaction. ensforge reports the step as awaiting signatures and
  follows the Safe until an owner executes it.
