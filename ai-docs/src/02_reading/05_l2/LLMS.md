# Reading L2 names

Some names live in an L2 namespace: their owner, expiry and records are on another chain. The parent name on
Ethereum points at the L2, and ensforge follows it. Reads such as `Records.get`, `Name.get` and `PrimaryName.get` take
these names like any other.

The namespaces the mainnet deployment lists (`Deployments.Profile.namespaces` in `@ensforge/contracts`):

- Basenames: `*.base.eth` on Base.
- Linea Names: `*.linea.eth` on Linea.
- Celonames: `*.celo.eth` on Celo.
- Durin: any second-level name whose Ethereum resolver points at a Durin registry on an L2.
- Namespace: names whose Ethereum resolver routes them to a Namespace registry on an L2, or off-chain.

A name is read on its L2 when the client reaches that chain: through `transports[chainId]`, or the chain's public RPC
while `publicRpc` is on (the default). Without either, records are read through Ethereum's Universal Resolver, which
asks the parent name's resolver, and `Name.get` reports only the name's location. Pass a transport for each L2 your
application reads: public RPCs are rate limited.

`Name.getLocation` says where a name outside ENS's registries lives: the L2 namespace, or the off-chain provider that
serves it. It answers `null` for names in ENS.

## Finding where a name lives

Tell names in ENS's registries from names in an L2 namespace or behind an
off-chain gateway, and read the chain an L2 name is on.

```ts
import { type Ensforge, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `null` for a name in ENS's registries on the ENS chain.
  const location = await Name.getLocation(ens, { name })

  if (location === null) return { where: "ens", chainId: ens.chain.id } as const

  if (location.kind === "l2") {
    // The namespace (`basenames`, `linea`, `celonames`, `durin`,
    // `namespace`), its parent such as `base.eth`, and the L2's chain ID.
    // Writes to the name are sent on that chain.
    return { where: "l2", namespace: location.id, parent: location.parent, chainId: location.chainId } as const
  }

  // A provider's database, served through its CCIP-Read gateway. The name
  // is read through the gateway and changed through the provider's API.
  return { where: "offchain", provider: location.provider, parent: location.parent } as const
}
```

## More examples

- **[A client for L2 names](./10_l2-client.ts)**:
  Give the client a transport for each L2 whose names the application reads.
  Reads stay the same: the client sends each one to the chain the name lives on.
