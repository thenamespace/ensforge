# @ensforge/sdk

The SDK for ENS: look up names, read and write records, and register and manage names.

Version 1.3.0 is being rewritten on the `feat/1.3` branch. So far it has the client, the error families, and
writes of arbitrary contract calls.

```ts
import { Ensforge, Write } from "@ensforge/sdk"
import { mainnet } from "viem/chains"

const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
const { hash } = await Write.send(ens, Write.fromCalls({ calls: [{ to, data }] }))
```

The Effect API has the same modules under `@ensforge/sdk/effect`.

## License

Apache-2.0
