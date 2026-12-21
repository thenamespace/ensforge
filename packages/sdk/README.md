# @ensforge/sdk

The SDK for ENS: look up names, read and write records, set primary names, and register and manage names. It reads
and writes ENSv1 and ENSv2 names alike, so your code never chooses between them.

```sh
pnpm add @ensforge/sdk viem effect
```

```ts
import { Ensforge, Records } from "@ensforge/sdk"
import { http } from "viem"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet, transports: { [mainnet.id]: http(process.env.MAINNET_RPC_URL) } })

const address = await Records.getAddress(ens, { name: "nick.eth" })
const profile = await Records.get(ens, { name: "nick.eth", texts: ["url", "description"] })
```

Every function takes the client first and returns a Promise. The Effect API at `@ensforge/sdk/effect` has the same
modules and functions, for applications written with Effect.

The package ships its guides for coding agents as `AGENTS.md`, with runnable examples in `ai-docs/`.

- [Documentation](https://ensforge.com/docs/sdk)
- [Upgrading from 1.2](https://ensforge.com/docs/sdk/from-1-2)
- [API reference](https://ensforge.com/docs/reference/sdk)

Node 22.19 or later. Peers: `viem`, `effect`, and `wagmi` 3 when you make a client from a wagmi config.

## License

Apache-2.0
