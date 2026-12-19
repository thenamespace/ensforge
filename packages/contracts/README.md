# @ensforge/contracts

ENS contract ABIs, deployment addresses, roles and interface IDs for viem.

```sh
pnpm add @ensforge/contracts viem
```

```ts
import { Abis } from "@ensforge/contracts"
import { createPublicClient, http, namehash } from "viem"
import { mainnet } from "viem/chains"

const client = createPublicClient({ chain: mainnet, transport: http() })

const owner = await client.readContract({
  address: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
  abi: Abis.v1.ensRegistry,
  functionName: "owner",
  args: [namehash("ens.eth")]
})
```

The ABIs are generated from pinned deployment records of ens-contracts and contracts-v2. See the
[documentation](https://ensforge.com/docs/contracts).

## License

Apache-2.0
