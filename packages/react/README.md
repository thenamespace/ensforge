# @ensforge/react

React hooks for ENS on `@ensforge/sdk`: read names and records with caching, Suspense and server rendering, and send
writes with progress.

Version 1.3.0 is being rewritten on the `feat/1.3` branch. So far it has the provider and read definitions.

```sh
pnpm add @ensforge/react @ensforge/sdk effect viem react
```

```ts
import { EnsforgeProvider } from "@ensforge/react"
import { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

export const App = () => createElement(EnsforgeProvider, { client: ens }, createElement(Profile))
```

Peers: `effect`, `react` 19, `scheduler` and `viem`.

## License

Apache-2.0
