# Plans and previews

A `Plan` is the transactions a write sends, grouped into steps, as plain data.

- A plan has an `id`, the `operation` that made it, its `chainId` and `account`, its `steps` and their `calls`,
  `requirements` (balances and token approvals), `warnings`, the contracts it `deploys`, and the names and addresses
  it `touches`.
- A step has an `id`, a `description` for a progress display, and its `calls`. A step may wait for chain time
  (`waitFor`), such as a registration's commitment age.
- `Plan.preview(ens, { plan })` simulates the plan with `eth_simulateV1` and returns every value it would change,
  before and after: owners, resolvers, expiries, fuses, roles, records, primary names and operator approvals.
- `Plan.toJson` and `Plan.fromJsonUnsafe` move a plan between processes. Bigints are written as decimal strings.
- `Write.prepare(ens, [a, b])` plans writes in order as one plan, each as if the ones before it had landed:
  `Records.set` after a `Resolver.set` writes to the new resolver, and subnames of a parent without a subregistry share
  one new registry.
- A write that has to read what an earlier one in the array changes fails with `PlanError` (`PlanStale`), such as
  records to copy, a transfer after a role grant, or a write to a resolver not deployed yet. Send the earlier one first.
- `Plan.mergeUnsafe([p1, p2])` merges plans prepared before, as they are: a plan does not see what the others change.
  Pass writes that depend on each other in one array instead. Plans for different chains or accounts cannot merge, nor
  can two that set the same name's subregistry.
- Sending a plan checks it again: a plan prepared before its name changed fails with `PlanError` (`PlanStale`), and a
  plan sent from another account with `PlanError` (`PlanAccountMismatch`).

## Previewing what a write changes

Simulate a plan and read every value it would change, before and after,
so the user sees the outcome before signing. Nothing is sent.

```ts
import { type Ensforge, Name, Plan, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  const plan = await Write.prepare(
    ens,
    Records.set({ name, texts: { url: "https://example.com" }, addresses: { btc: null } }),
    { account: owner }
  )

  // The plan's calls run with `eth_simulateV1` on top of the latest block, and
  // the name is read before and after with the same reads as `Records.get`
  // and `Name.get`. The RPC must support `eth_simulateV1`.
  const preview = await Plan.preview(ens, { plan, account: owner })

  // Only values that differ are listed. `field` says what changed, and the
  // fields next to it say which record: `key` for a text, `coinType` for an
  // address. A removed record's `after` is `null`.
  const changes = preview.changes.map((change) => {
    switch (change.field) {
      case "text":
        return `text ${change.key}: ${change.before} -> ${change.after}`
      case "address":
        return `address ${change.coinType}: ${change.before} -> ${change.after}`
      default:
        return change.field
    }
  })

  return { blockNumber: preview.blockNumber, changes }
}
```

## More examples

- **[Preparing on a server, signing in the browser](./10_plan-as-json.ts)**:
  A plan is plain data. Prepare it where the RPC keys live, send it as JSON,
  and send it from the browser with the user's wallet.
- **[Sending writes that build on each other](./15_writes-that-build-on-each-other.ts)**:
  Point a name at a new resolver, write its records there and make it the
  signer's primary name, in one send. Each write of an array is planned as if
  the ones before it had landed.
- **[Sending several writes as one plan](./20_merging.ts)**:
  Pass an array of writes to plan them in order as one plan, each as if the
  ones before it had landed, or merge plans prepared before with
  `Plan.mergeUnsafe`. A wallet with EIP-5792 batching sends the merged steps as
  one bundle.
