---
title: "Plans and previews"
description: "What a plan holds, previewing its changes before signing, moving it as JSON, and merging writes."
---

A `Plan` is the transactions a write sends, grouped into steps, as plain data.

- A plan has an `id`, the `operation` that made it, its `chainId` and `account`, its `steps` and their `calls`,
  `requirements` (balances and token approvals), `warnings`, the contracts it `deploys`, and the names and addresses
  it `touches`.
- A step has an `id`, a `description` for a progress display, and its `calls`. A step may wait for chain time
  (`waitFor`), such as a registration's commitment age.
- `Plan.preview(ens, { plan })` simulates the plan with `eth_simulateV1` and returns every value it would change,
  before and after: owners, resolvers, expiries, fuses, roles, records, primary names and operator approvals.
- `Plan.toJson` and `Plan.fromJsonUnsafe` move a plan between processes. Bigints are written as decimal strings.
- `Write.prepare(ens, [a, b])` plans writes in order as one plan. `Plan.mergeUnsafe([p1, p2])` merges plans prepared before.
  Plans for different chains or accounts cannot merge.
- Sending a plan checks it again: a plan prepared before its name changed fails with `PlanError` (`PlanStale`), and a
  plan sent from another account with `PlanError` (`PlanAccountMismatch`).
