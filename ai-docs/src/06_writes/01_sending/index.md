---
title: "Sending a write"
description: "Prepare, simulate, estimate and send a write, follow its steps, and send contract calls of your own."
---

Every ensforge write sends the same way, through the `Write` module.

- `Write.prepare(ens, write)` plans the write against current state and returns its `Plan`, without sending it.
- `Write.simulate` runs every step without sending it, and reports each step's error. `Write.estimateGas` returns
  the gas, with 20% headroom per call, and the value the calls send.
- `Write.send(ens, write)` plans, simulates and sends the write, then waits for its receipts. It resolves with the
  write's `value`, its `plan`, the last `hash`, every `hashes` and the `receipts`.
- A write that would revert rejects before the wallet prompt, with the revert explained as a typed error.
- `account` selects the signer for one call; the client's signer by default. Planning needs only an address.
- Plans and simulations read the latest block, whatever the client's `blockTag`.
- `Write.send(ens, [a, b])` sends several writes as one plan, each planned as if the ones before it had landed. See
  [Plans and previews](../02_plans/LLMS.md).
- `onStep` reports each step as `waiting`, `awaiting-signatures`, `submitted`, `confirmed` or `failed`.
- `confirmations` sets how many confirmations to wait for (1 by default). `timeout` limits each wait.
- Aborting with `signal` rejects at once, but cannot close a wallet prompt. When the user still approves it, its
  transaction is saved to the plan's progress, so `Write.resume` confirms it.
- An RPC without `eth_simulateV1` simulates each call alone, and `Write.simulate` leaves out the steps it cannot check.
- For a plan that waits for chain time, `Write.estimateGas` covers the gas of the steps before the first wait only.
- `Write.fromCalls({ calls })` makes a write from contract calls ensforge has no function for.

A send rejects with `WalletError`, `ChainError`, `PlanError`, `ConfigError` or `GatewayError`, plus the errors of the
write's own planner, such as `AuthorizationError` for an account that may not change the name.
