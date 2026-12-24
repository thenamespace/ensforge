---
title: "HCA executors"
description: "Who runs the HCA's executions: the owner's wallet, an ERC-4337 bundler, Pimlico, Rhinestone, or your own."
---

An executor delivers the HCA's executions for `Hca.route({ executors })`.

- `HcaExecutor.owner()`, the default, has the owner's wallet send `executeByOwner` transactions. The owner pays gas.
  The owner cannot be a Safe there.
- `HcaExecutor.bundler({ url, paymaster })` sends owner-signed ERC-4337 UserOperations on EntryPoint v0.7 through any
  bundler. Without a paymaster, the HCA pays gas from its EntryPoint deposit or its balance.
- `HcaExecutor.pimlico({ apiKey, sponsor })` is the bundler on Pimlico. Without `sponsor`, it needs no sponsorship
  policy: the deposit pays.
- `HcaExecutor.rhinestone({ sdk })` runs executions as Rhinestone intents through the app's patched Rhinestone SDK. It
  is the only built-in executor that runs session executions.
- `HcaExecutor.make({ id, capabilities, send, status })` makes an executor from Promise functions.
- Without a session, the route uses the first executor in the list. With one, it uses the first that runs sessions,
  and rejects with `HcaError` (`HcaExecutorUnsupported`) when none does.
- `Hca.getDeposit`, `Hca.addDeposit` and `Hca.withdrawDeposit` read and move the HCA's EntryPoint deposit.
