# HCA executors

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

## Choosing who runs the HCA's executions

An executor delivers the HCA's executions: the owner's wallet by default, or
an ERC-4337 bundler such as Pimlico, so the owner signs instead of sending a
transaction and needs no native gas.

```ts
import { type Ensforge, Hca, HcaExecutor, Name, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // Pimlico when the app has a key, the owner's wallet otherwise. Without
  // `sponsor`, the HCA pays gas from its EntryPoint deposit or its balance, so
  // no sponsorship policy is needed. `sponsor: true` uses Pimlico's paymaster.
  const apiKey = process.env["PIMLICO_API_KEY"]
  const executor = apiKey === undefined ? HcaExecutor.owner() : HcaExecutor.pimlico({ apiKey })

  // Without a session, the route uses the first executor in the list: it never
  // falls back to the next one when a send fails.
  const via = Hca.route({ executors: [executor] })
  const plan = await Write.prepare(ens, Hca.execute({ calls: [{ to: owner, data: "0x", value: 0n }] }), {
    account: owner,
    via
  })

  return {
    executor: executor.id,
    // What the executor can do besides running the owner's executions.
    capabilities: executor.capabilities,
    account: plan.account
  }
}
```

## More examples

- **[Funding the HCA's EntryPoint deposit](./10_deposit.ts)**:
  A bundler without a paymaster takes the gas of each UserOperation from the
  HCA's deposit on the ERC-4337 EntryPoint. Read it, and top it up from the
  owner when it runs low.
