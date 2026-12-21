## Testing an application

`@ensforge/testing` runs an application's tests on a local ENS devnet, on the owner's
[`devnet`](https://www.npmjs.com/package/devnet) package and anvil. The package is unstable: its API can change in any
release.

```sh
pnpm add -D @ensforge/testing @ensforge/sdk devnet effect viem
```

- `EnsDevnet` declares the devnets: `Mainnet` (ENS as on mainnet), `Sepolia`, `V1Live` (ENSv1 before ENSv2), `L2`
  (`Mainnet` with Base, Optimism, Linea and Celo) and `Indexed` (`Mainnet` on chain ID 1, for an indexer).
- Point devnet's Vitest plugin at a declaration: `devnet({ config: "./test/devnet.ts", export: "Mainnet" })`, with
  `export { Mainnet } from "@ensforge/testing/EnsDevnet"` in `test/devnet.ts`. Then `devnetTest(Mainnet)` from
  `devnet/vitest` gives each test the chain as `l1`.
- Each devnet seeds name states, called fixtures. Select one with `l1.fixtures.byId("v1.wrapped")`, by tags with
  `where` and `one`, or by catalog case with `forCase`.
- `DevnetClient.make(l1)` is an ensforge client on the devnet, with no public RPC fallback. `DevnetClient.layer(l1)`
  provides it to the Effect API.
- `Accounts` holds the dev accounts the fixtures belong to, such as `Accounts.alice`.
- `NameArbitrary` holds name arbitraries for property tests.
- The first run deploys ENS and seeds every fixture, then caches the state in `.devnet/cache`. Later runs load it.

The examples below are test bodies: the AI docs run each one with `DevnetClient.make(l1)` and a fixture's name.
