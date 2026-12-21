# ensforge documentation

ensforge is the SDK for ENS, the Ethereum Name Service. It looks up names, reads and writes their records, and
registers and manages names. It handles ENSv1 and ENSv2 names alike, so your code never chooses between them.

The public API is a Promise API, in the style of viem: `import { Ensforge, Records } from "@ensforge/sdk"`. Every
function takes an `Ensforge` client first and returns a Promise. An optional Effect API at `@ensforge/sdk/effect`
mirrors it module by module. Its functions return an `Effect` that needs the `Ensforge` service. Use it only when your
application is written with Effect.

When you work in a project that depends on ensforge, use these guides and the installed packages. Avoid other copies
of the ENS documentation or older ensforge releases: their APIs differ.

- The guides below explain each task and link to runnable examples. Links are relative to this file.
- The [API reference](./ai-docs/reference/README.md) lists every export of each package.
- The package's `src/` directory holds the source. Each module's TSDoc describes its functions, errors and gotchas.

The packages:

- `@ensforge/sdk`: names, records, primary names, registration, writes and errors.
- `@ensforge/contracts`: the ENS contract ABIs, deployments, roles and interface IDs.
- `@ensforge/react`: React hooks over the sdk.
- `@ensforge/testing`: an ENS devnet for your application's tests.

**Note**: The examples contain comments for illustration. In practice, you would not include these comments in your
code.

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

### Making a client

Make one client for the application and pass it to every call. The chain
selects the ENS deployment, and the transports say how each chain is reached.

```ts
import { Ensforge } from "@ensforge/sdk"
import { http } from "viem"
import { base, mainnet } from "viem/chains"

export const program = async () => {
  const ens = Ensforge.make({
    chain: mainnet,
    // The RPC URLs come from the environment. A chain without a transport falls
    // back to its public RPC, which is rate limited.
    transports: {
      [mainnet.id]: http(process.env["MAINNET_RPC_URL"]),
      // Basenames live on Base: ensforge reads them there.
      [base.id]: http(process.env["BASE_RPC_URL"])
    }
  })

  // Making a client sends no request. Its viem clients are built on first use
  // and shared by every call, so concurrent reads share one multicall.
  return ens.deployment.name
}
```

### Reading a name

Resolve a name to its address, then read a few of its records. Each function
takes the client first and the call's options second, and returns a Promise.

```ts
import { type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The ETH address, or `null` when the name has none. ensforge normalizes the
  // name and finds its resolver, on ENSv1 or ENSv2, so the caller passes the
  // name as the user typed it.
  const address = await Records.getAddress(ens, { name })

  // `Records.get` reads several records in one request. The result has only
  // the fields you select, and a record that is not set is `null`.
  const profile = await Records.get(ens, {
    name,
    texts: ["url", "description"],
    addresses: ["btc"]
  })

  return {
    address,
    url: profile.texts.url,
    description: profile.texts.description,
    btc: profile.addresses.btc
  }
}
```

### More examples

- **[Using the Effect API](./ai-docs/src/01_getting-started/10_effect-api.ts)**:
  The same reads with `@ensforge/sdk/effect`, for applications written with
  Effect. Each function returns an `Effect` that needs the `Ensforge` service
  and fails with typed errors.

## Reading ENS data

Reads take the client and a name, and work wherever the name lives: ENSv1, ENSv2, an L2 namespace or an off-chain
gateway. Each topic below has its own guide.

- **[Reading records](./ai-docs/src/02_reading/01_records/LLMS.md)**: Addresses, text records and content hashes in one request, single records, and strict reads.
- **[Reading primary names](./ai-docs/src/02_reading/02_primary-names/LLMS.md)**: The name an address chooses to show, on Ethereum and on L2 chains, for one address or many.
- **[Reading a name's state](./ai-docs/src/02_reading/03_names/LLMS.md)**: Owner, expiry, status and where a name lives, on ENSv1, ENSv2 or an L2.
- **[Reading DNS names](./ai-docs/src/02_reading/04_dns/LLMS.md)**: DNS names imported into ENS, and names resolved off-chain through DNSSEC.
- **[Reading L2 names](./ai-docs/src/02_reading/05_l2/LLMS.md)**: Names that live on an L2, such as Basenames, and the transports they need.
- **[Reading a name's history](./ai-docs/src/02_reading/06_events/LLMS.md)**: A name's past events from the chain and new events as they happen.

## Querying an indexer

Lists that the chain cannot answer, such as the names an address owns, through an indexer.

## Registering names

Pricing, availability and registering `.eth` names.

## Managing names

Subnames, ownership, roles, approvals and the NameWrapper.

## Sending writes

Writes as values you prepare, simulate, estimate and send, alone or merged into one plan.

## Hidden contract accounts

The smart account ENS gives each owner (HCA): reading and verifying it, and sending writes as it.

## Migrating names to ENSv2

Whether a name can migrate, what it becomes, and the write that migrates it with its resolver, records and subnames.

## Handling errors

The error families, their reasons and codes, and which errors to retry.

## Using ensforge with React

Hooks from `@ensforge/react` over the sdk's reads and writes.

## Using the contracts package

ABIs, deployments, roles and interface IDs from `@ensforge/contracts`.

## Testing an application

Running an application's tests on an ENS devnet with `@ensforge/testing`.
