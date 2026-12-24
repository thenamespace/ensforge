---
title: "Wallets"
description: "Signing with a viem wallet client, a local account or wagmi, EIP-5792 batches and paymasters, Safes, and off-chain writes."
---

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
