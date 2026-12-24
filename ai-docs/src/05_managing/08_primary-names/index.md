---
title: "Setting primary names"
description: "PrimaryName.set on Ethereum, as the default for every EVM chain, or on an L2, and signed claims relayed for L2s."
---

A primary name is the name an address chooses to be shown as (ENSIP-19). `PrimaryName.set` sets or clears it.

- `coin` picks the record: `"eth"` (the default) for Ethereum, `"default"` for the name every EVM chain falls back
  to, `"all"` to set the default and clear Ethereum's own, or an L2 such as `{ chainId: 8453 }`, set on that L2.
- The name must resolve back to the address, or the write fails with `ResolverError` (`PrimaryNameMismatch`).
  `ensureForward: true` writes the missing address first, in the same plan, with `verify: false` too. `verify: false`
  skips the check. A lookup that fails rejects with its own error, such as `GatewayError`.
- `name: null` clears it. `address` names another address the signer may name: on Ethereum, one whose registry
  operator it is, or a contract it owns (Ownable) or names (ENSv2 ContractNamer).
- `PrimaryName.signClaim` signs one claim for several L2s with no transaction. Anyone relays it on each chain with
  `PrimaryName.set({ claim, signature, coin })`. A claim expires within an hour.
- `Registration.register` with `primaryName: true` sets it at registration.
