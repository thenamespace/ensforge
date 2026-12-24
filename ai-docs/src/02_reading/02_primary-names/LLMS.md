# Reading primary names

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

## Showing an address's primary name

Show the name an address chose instead of the address itself. The name
counts only when it resolves back to the address, so nobody can claim
another account's name.

```ts
import { type Ensforge, PrimaryName, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // In an app the address comes from the connected wallet or a transaction.
  // Here it is the address the name points at.
  const address = await Records.getAddress(ens, { name, strict: true })

  // The primary name on Ethereum. It is `null` when the address has none, or
  // when its name does not resolve back to the address.
  const primaryName = await PrimaryName.get(ens, { address })

  // Show the name when there is one, and the address otherwise.
  return primaryName ?? address
}
```

## More examples

- **[Reading the primary names of a list](./10_many-addresses.ts)**:
  Read the primary names of many addresses at once, such as the accounts in
  a table or an activity feed. The answer has one entry per address, in order.
- **[Reading primary names on other chains](./11_chains.ts)**:
  An address can choose a different primary name on each L2, and a default
  name for every EVM chain. Pass the chain the app runs on as `coin`.
