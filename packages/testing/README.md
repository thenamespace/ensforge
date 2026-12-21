# @ensforge/testing

Test apps against ENS on a local devnet. ENSv1 and ENSv2 run from their real contracts, with the NameWrapper,
resolvers, CCIP-Read gateways and seeded name states (fixtures). The devnets run on
[`devnet`](https://www.npmjs.com/package/devnet) and anvil.

```sh
pnpm add -D @ensforge/testing @ensforge/sdk devnet effect viem
```

Point devnet's Vitest plugin at a declaration:

```ts
// test/devnet.ts
export { Mainnet } from "@ensforge/testing/EnsDevnet"

// vitest.config.ts
import { devnet } from "devnet/vitest/plugin"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [devnet({ config: "./test/devnet.ts", export: "Mainnet" })]
})
```

Then read and write against it:

```ts
// test/name.test.ts
import { Name } from "@ensforge/sdk"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { devnetTest } from "devnet/vitest"
import { expect } from "vitest"
import { Mainnet } from "./devnet.ts"

const test = devnetTest(Mainnet)

test("reads a wrapped name", async ({ l1 }) => {
  const fixture = await l1.fixtures.byId("v1.wrapped")
  const ens = DevnetClient.make(l1)

  const state = await Name.get(ens, { name: fixture.name })

  expect(state.kind).toBe("v1-wrapped")
  expect(state.owner).toBe(Accounts.alice.address)
})
```

The first run deploys ENS and seeds every fixture, then caches the state in `.devnet/cache`. Later runs load it. The
package also has `Sepolia`, `V1Live` and `L2` declarations, the dev accounts (`Accounts`) and name arbitraries for
property tests (`NameArbitrary`). See the [documentation](https://ensforge.com/docs).

## License

Apache-2.0
