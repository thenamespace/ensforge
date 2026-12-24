# Sending a write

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

## Checking a write before sending it

Make a write, plan it for the account that will sign, then simulate it and
estimate its gas. Nothing is signed or sent, so a review screen can show what
the write does and what it costs before the wallet prompt.

```ts
import { type Ensforge, Name, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Making a write reads nothing and sends nothing. It is a value that says
  // what to change, so it can be kept, compared with `Write.key` or sent later.
  const write = Records.set({ name, texts: { url: "https://example.com" } })

  // The account that signs. Here it is the name's owner; in an app it is the
  // connected wallet's account, which the client passes by default.
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // `Write.prepare` plans the write against current state: it finds the
  // resolver, checks that the account may write to it, and encodes the calls.
  const plan = await Write.prepare(ens, write, { account: owner })

  // Pass the plan, not the write, so these calls check what the wallet will
  // be asked to send. A step that would revert reports why in `error`.
  const simulation = await Write.simulate(ens, plan, { account: owner })
  const estimate = await Write.estimateGas(ens, plan, { account: owner })

  return {
    steps: plan.steps.map((step) => step.description),
    warnings: plan.warnings.map((warning) => warning.code),
    ok: simulation.ok,
    // Gas for every step, with the headroom ensforge sends each call with.
    gas: estimate.gas,
    // Wei the calls send, such as a registration's price.
    value: estimate.value
  }
}
```

## More examples

- **[Sending a write and following its steps](./10_send.ts)**:
  Send a write with the client's wallet and show each step's progress. The
  Promise resolves once the receipts arrive, with the write's value, its plan
  and every transaction hash.
- **[Sending calls ensforge has no function for](./20_custom-calls.ts)**:
  Wrap contract calls in `Write.fromCalls` to send them through the same
  pipeline as every ensforge write: simulation, progress, receipts, and
  reverts decoded against every ENS contract error.
