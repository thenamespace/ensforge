## Getting started

Install the sdk with its peer dependencies, `viem` and `effect`:

```sh
pnpm add @ensforge/sdk viem effect
```

Every call takes an `Ensforge` client. `Ensforge.make` builds one from the chain ENS lives on, `mainnet` or `sepolia`
from `viem/chains`, which selects the ENS deployment. A client is an immutable value: make it once and share it.

Pass an RPC transport for each chain you read in production. Without one, ensforge uses the chain's public RPC, which
is rate limited. Names that live on an L2 are read on that L2, so give its transport too when your application reads
them.
