<img src="./apps/docs/public/logo.svg" alt="ensforge" width="72" height="72" />

# ensforge

[![npm](https://img.shields.io/npm/v/@ensforge/sdk?label=%40ensforge%2Fsdk)](https://www.npmjs.com/package/@ensforge/sdk)
[![CI](https://github.com/thenamespace/ensforge/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/thenamespace/ensforge/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@ensforge/sdk)](./LICENSE)

The TypeScript SDK for ENS (Ethereum Name Service). Look up names, read and write their records, and register and
manage names. Your code passes a name, and ensforge finds where it lives: ENSv1, ENSv2, an L2 or an off-chain gateway.

[Documentation](https://ensforge.com/docs/sdk) · [API reference](https://ensforge.com/docs/reference/sdk) ·
[React](https://ensforge.com/docs/react) · [Upgrading from 1.2](https://ensforge.com/docs/sdk/from-1-2)

## Install

```sh
pnpm add @ensforge/sdk viem effect
```

It runs in browsers and on Node.js 22.19 or later. `viem` and `effect` are peer dependencies.

## Read a name

```ts
import { Ensforge, PrimaryName, Records } from "@ensforge/sdk"
import { http } from "viem"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({
  chain: mainnet,
  transports: { [mainnet.id]: http(process.env.MAINNET_RPC_URL) }
})

const address = await Records.getAddress(ens, { name: "nick.eth" })
const profile = await Records.get(ens, { name: "nick.eth", texts: ["url", "description"] })
const name = await PrimaryName.get(ens, { address: "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5" })
```

## Change a name

A write is a value that says what to change. `Write.send` checks it, simulates it, then asks the wallet to sign.
Writes sent together go as one plan. A wallet that sends atomic batches signs once.

```ts
import { Records, Subname, Write } from "@ensforge/sdk"
import { fromConfig } from "@ensforge/sdk/Wagmi"

// Your app's wagmi config. A viem wallet client or a local account works too.
const ens = fromConfig(wagmiConfig)

await Write.send(ens, [
  Records.set({ name: "wallet.eth", texts: { url: "https://example.com" } }),
  Subname.create({ name: "alice.wallet.eth", owner: aliceAddress })
])
```

## What it covers

- **[Look up names](https://ensforge.com/docs/sdk/addresses)**: addresses on any chain, text records, avatars, content
  hashes, primary names, owners, expiries and events.
- **[Register and renew](https://ensforge.com/docs/sdk/register-a-name)**: availability, prices, and commit and reveal in
  one write.
- **[Manage names](https://ensforge.com/docs/sdk/set-records)**: records, resolvers, subnames, roles, transfers and
  primary names.
- **[Send writes](https://ensforge.com/docs/sdk/send-a-write)**: preview the changes, batch them, and resume after a
  reload.
- **[Smart accounts](https://ensforge.com/docs/sdk/hca)**: send writes through ENS's hidden contract accounts, with a
  bundler, a paymaster or a session key.
- **[Migrate to ENSv2](https://ensforge.com/docs/sdk/migrate-to-ensv2)**: check a name, then move it with its records and
  subnames.

The API is Promises, in the style of viem. Applications written with Effect can use the same modules from
[`@ensforge/sdk/effect`](https://ensforge.com/docs/sdk/effect-api). [Known limitations](https://ensforge.com/docs/known-limitations) lists what ensforge cannot do.

## Packages

| Package                                                 | What it is                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------ |
| [`@ensforge/sdk`](./packages/sdk/README.md)             | The SDK: names, records, registration, writes and smart accounts         |
| [`@ensforge/react`](./packages/react/README.md)         | React hooks with shared caching, Suspense and server rendering           |
| [`@ensforge/contracts`](./packages/contracts/README.md) | ENS ABIs, deployment addresses, roles and interface IDs for viem         |
| [`@ensforge/testing`](./packages/testing/README.md)     | A local ENS devnet with seeded names, for app tests. Its API is unstable |

## Coding agents

Install the skill so your coding agent uses ensforge and the guides bundled with the installed version:

```sh
npx skills add thenamespace/ensforge
```

Or point your agent at [`skills/ensforge/SKILL.md`](./skills/ensforge/SKILL.md).

## Contributing

You need Node.js 26.15.1 or later, pnpm 12, and anvil 1.10.1 for the tests that run on a devnet.

```sh
pnpm install
pnpm check
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the workflow and [SECURITY.md](./SECURITY.md) to report a vulnerability.

## License

[Apache-2.0](./LICENSE)
