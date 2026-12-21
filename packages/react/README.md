# @ensforge/react

React hooks for ENS on `@ensforge/sdk`: read names and records with shared caching, Suspense and server rendering, and
send writes with their progress.

```sh
pnpm add @ensforge/react @ensforge/sdk effect viem react
```

```tsx
import { EnsforgeProvider, useName } from "@ensforge/react"
import { Ensforge } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet })

const Owner = ({ name }: { name: string }) => {
  const { data, error, isLoading } = useName({ name })
  if (isLoading) return "Loading"
  if (error !== undefined) return error.message

  return `${name} is owned by ${data?.owner ?? "nobody"}`
}

export const App = () => (
  <EnsforgeProvider client={ens}>
    <Owner name="nick.eth" />
  </EnsforgeProvider>
)
```

- [Documentation](https://ensforge.com/docs/react)
- [Upgrading from 1.2](https://ensforge.com/docs/sdk/from-1-2#react)
- [API reference](https://ensforge.com/docs/reference/react)

Node 22.19 or later. Peers: `effect`, `react` 19, `scheduler` and `viem`; it depends on `@ensforge/sdk`.

## License

Apache-2.0
