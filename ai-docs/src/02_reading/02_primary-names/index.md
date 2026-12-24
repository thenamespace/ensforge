---
title: "Reading primary names"
description: "The name an address chooses to show, on Ethereum and on L2 chains, for one address or many."
---

A primary name is the name an address chose to be shown as (ENSIP-19). The `PrimaryName` module reads it.

- `PrimaryName.get` reads the primary name of one address. `PrimaryName.getMany` reads many, aligned with the input.
- A name counts only when its address record for the chain is the address. Otherwise the read answers `null`, so
  nobody can claim another account's name. `verify: false` skips this check. A gateway that fails during the check
  fails the read with its `GatewayError`.
- `coin` selects the chain: Ethereum by default, an EVM chain such as `{ chainId: 8453 }`, or `"default"`. A chain
  without a primary name of its own falls back to the default one.
- An L2 with ENS's `L2ReverseRegistrar` (Base, OP Mainnet, Arbitrum One, Linea, Scroll) is read on the L2 when the
  client reaches that chain. Otherwise it is read through Ethereum.
- With `strict: true`, a read fails with a `ResolverError` instead: `PrimaryNameNotSet` or `PrimaryNameMismatch`.
- A stored name that is not normalized counts as no primary name.
