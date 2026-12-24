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
- **[Making a client from a viem client](./ai-docs/src/01_getting-started/11_from-viem.ts)**:
  Reuse a viem client the application already has. Its chain selects the ENS
  deployment, and its transport reads that chain.
- **[Configuring a client for production](./ai-docs/src/01_getting-started/12_client-options.ts)**:
  Set the transports, the storage gateways, an indexer and where sent writes
  keep their progress. Every option has a default, so set only what the
  application needs.
- **[Making a client from a wagmi config](./ai-docs/src/01_getting-started/13_from-wagmi.ts)**:
  Make the client from the app's wagmi config. Reads use wagmi's clients, and
  writes use whichever wallet wagmi has connected when they run.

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

Some questions the chain cannot answer with a few reads: the names an address owns, a name's subnames, its whole
history, a search by label. An indexer answers them. The `Indexer` module reads through the indexer the client was
made with: `Ensforge.make({ chain, indexer })`.

- `IndexerBigname.make()`: the bigname indexer (`https://api.bigname.sh`, `https://sepolia.api.bigname.sh`), the one
  the ENS app reads. It serves ENSv1 and ENSv2 names, records, subnames, history, permissions, registries and
  resolvers, and reads at a snapshot (`at`) or at `safe` or `finalized` finality.
- `IndexerGoldsky.make()`: the Goldsky-hosted indexer (`https://ens-api.goldsky.com`, mainnet), which serves
  bigname's API with fewer fields, and Basenames. It reads only the latest state.
- `IndexerFallback.make([a, b])`: asks each indexer in order. The next one is asked when one is unavailable, rate
  limiting, behind, or does not serve the read. Not found is an answer.
- `Indexer.make` (Effect functions) and `Indexer.fromPromise` (Promise functions) wrap your own API. Implement only
  the methods you serve.

Other chains need `url`. Pass `headers` for an API key, never the URL, which `Ensforge.cacheKey` holds. `cache: true`
revalidates repeated bigname reads with ETags. [Choosing an indexer](./ai-docs/src/13_production/20_indexers.ts) makes
a client with a fallback of both.

Without an indexer, `Indexer` reads fail with `ConfigError` (`IndexerNotConfigured`).

Lists answer a page: `items`, `cursor`, `hasMore` and `totalCount`. Pass the `cursor` back for the next page, or let
`Indexer.paginate` follow it. `Indexer.lookup` answers the first page of each address's names: `hasMore` on a result
says when `Indexer.getNamesForAddress` has others.

`Indexer.getName`, `Indexer.getRecords`, `Indexer.getPrimaryName`, `Indexer.getRegistry` and `Indexer.getResolver`
answer `null` when the indexer does not know the resource. With `strict: true` they fail with `IndexerError`
(`IndexerNotFound`) instead.

Indexers lag the chain. After a write, wait for the indexer to reach the write's block with `Indexer.waitForBlock`
before reading from it. Reads from the chain (`Records.get`, `Name.get`) need no wait.

Indexer reads fail with an `IndexerError` whose reason says why: `IndexerUnavailable`, `IndexerRateLimited`,
`IndexerBehind`, `IndexerUnsupported` (the indexer does not serve the read, its namespace or its chain),
`IndexerNotFound`, `IndexerRequestRejected` and `IndexerResponseInvalid`. Names of Linea Names and Celonames fail
with `IndexerUnsupported`: no indexer serves them.

Indexers disagree on some fields and lag the chain. For the current state of one name, read it on-chain with
`Name.get` and `Records.get`.

These examples need an indexer service. They are type-checked, but not run on the test devnet.

### Listing names

List the names an address owns, a name's subnames, and names found by
label. The chain cannot answer these with a few reads; the client's indexer
can.

```ts
import { type Ensforge, Indexer, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // `relation` also takes "manager", "roleHolder", "resolvesTo" and
  // "formerOwner"; the default, "any", is owner, manager and role holder.
  const owned = await Indexer.getNamesForAddress(ens, { address: owner, relation: "owner" })

  // A name's direct children, and a search by label.
  const subnames = await Indexer.getSubnames(ens, { name, limit: 100 })
  const found = await Indexer.search(ens, { query: name.split(".")[0] ?? name })

  // Each list answers one page: `items`, `cursor`, `hasMore` and
  // `totalCount`, when the indexer counts it.
  return {
    owned: owned.items.map((item) => item.name),
    subnames: subnames.items.map((item) => item.name),
    found: found.items.map((item) => item.name),
    moreSubnames: subnames.hasMore
  }
}
```

### More examples

- **[Reading every page](./ai-docs/src/03_indexer/10_pages.ts)**:
  Follow a list's cursor page by page. The next page loads only when the loop
  asks for it, so `break` stops the requests.
- **[Reading a name and its history](./ai-docs/src/03_indexer/20_name-and-history.ts)**:
  Read what the indexer knows about a name, and its events newest first.
  Every answer says which indexer gave it and the chain state it was read at.
- **[Reading after a write](./ai-docs/src/03_indexer/30_after-a-write.ts)**:
  Wait for the indexer to reach a write's block before reading from it.
  Indexers lag the chain; reads from the chain, such as `Name.get`, need no
  wait.

## Registering names

The `Registration` module prices, registers and renews `.eth` second-level names. Every new name is registered on
ENSv2, and a name still on ENSv1 renews through ENSv1's renewer, so callers never pick a version. Payment is in an
ERC-20 token, USDC by default; the registrar takes no ETH. Each topic below has its own guide.

- **[Availability and prices](./ai-docs/src/04_registration/01_prices/LLMS.md)**: Whether a .eth name can be registered, what it costs in each payment token, and the registrar's parameters.
- **[Registering names](./ai-docs/src/04_registration/02_registering/LLMS.md)**: Commit and reveal in one write, records and a primary name at registration, committing first, and resuming.
- **[Renewing names](./ai-docs/src/04_registration/03_renewing/LLMS.md)**: Renewal prices and the write that renews names by a duration or up to one date.

## Managing names

Every change to a name is a write: a value you send with `Write.send(ens, write)`, prepare with `Write.prepare`, or
send together with other writes as one plan. Making a write reads nothing and never fails. When it is prepared or
sent, ensforge reads the name, picks the contracts for wherever it lives (ENSv1, the NameWrapper, ENSv2 or an L2
namespace), and refuses before the wallet prompt when the signer may not make the change, with the
`AuthorizationError` the contract would revert with. Writes sent together are planned in order, each as if the ones
before it had landed. Each topic below has its own guide.

- **[Writing records](./ai-docs/src/05_managing/01_records/LLMS.md)**: Records.set for texts, addresses and content hashes, checking a form, typed records with a schema, and clearing.
- **[Changing resolvers](./ai-docs/src/05_managing/02_resolvers/LLMS.md)**: Pointing a name at a resolver with its records, deploying a PermissionedResolver, sharing records, and upgrading.
- **[Subnames](./ai-docs/src/05_managing/03_subnames/LLMS.md)**: Creating, updating and removing the names under a name you hold, on ENSv1, wrapped ENSv1 and ENSv2.
- **[Registries](./ai-docs/src/05_managing/04_registries/LLMS.md)**: Describing an ENSv2 name's subregistry, deploying and attaching one, its token metadata, upgrading and replacing it.
- **[Roles and permissions](./ai-docs/src/05_managing/05_roles-and-permissions/LLMS.md)**: Checking and explaining who may change a name, reading and granting ENSv2 roles, and record access.
- **[Approvals](./ai-docs/src/05_managing/06_approvals/LLMS.md)**: Operators for all of an owner's names, the address approved for one name's token, and resolver delegates.
- **[Transferring names](./ai-docs/src/05_managing/07_transfers/LLMS.md)**: Name.transfer on ENSv1, ENSv2 and L2s, with the recipient's address, delegates and record control.
- **[Setting primary names](./ai-docs/src/05_managing/08_primary-names/LLMS.md)**: PrimaryName.set on Ethereum, as the default for every EVM chain, or on an L2, and signed claims relayed for L2s.
- **[Agent registrations](./ai-docs/src/05_managing/09_agent-registrations/LLMS.md)**: ENSIP-25 text records that attest a name belongs to an AI agent in a registry such as ERC-8004's.

## Sending writes

A write is a value that says what to change, such as `Records.set({ name, texts })`. Making one reads and sends
nothing. The `Write` module plans, simulates, estimates and sends it, and the `Plan` module reads, previews, merges and
stores the plans. Each topic below has its own guide.

- **[Sending a write](./ai-docs/src/06_writes/01_sending/LLMS.md)**: Prepare, simulate, estimate and send a write, follow its steps, and send contract calls of your own.
- **[Plans and previews](./ai-docs/src/06_writes/02_plans/LLMS.md)**: What a plan holds, previewing its changes before signing, moving it as JSON, and merging writes.
- **[Progress and resume](./ai-docs/src/06_writes/03_progress/LLMS.md)**: Where sent plans keep their progress, resuming an interrupted send, and recording transactions sent outside ensforge.
- **[Wallets](./ai-docs/src/06_writes/04_wallets/LLMS.md)**: Signing with a viem wallet client, a local account or wagmi, EIP-5792 batches and paymasters, Safes, and off-chain writes.

## Hidden contract accounts

A hidden contract account (HCA) is the smart account ENS gives each owner. The owner's wallet controls it, and it
makes calls as `msg.sender` for the owner: one atomic execution for many calls, sponsored gas, or prompt-free writes
with a session key. Each topic below has its own guide.

- **[HCA accounts](./ai-docs/src/07_hca/01_accounts/LLMS.md)**: Predicting, reading and verifying an owner's HCA, routing writes through it, and its upgrades and governance.
- **[HCA executors](./ai-docs/src/07_hca/02_executors/LLMS.md)**: Who runs the HCA's executions: the owner's wallet, an ERC-4337 bundler, Pimlico, Rhinestone, or your own.
- **[HCA sessions](./ai-docs/src/07_hca/03_sessions/LLMS.md)**: Approving a session key for prompt-free writes, storing and checking sessions, and revoking them.

## ENSv1 names and migration to ENSv2

Some names still live on ENSv1. ensforge reads and writes them like any other name. A few things exist only there:
the NameWrapper and its fuses, the manager and TTL of the ENS registry, and the migration that moves a name to ENSv2.
Each topic below has its own guide.

- **[The NameWrapper and fuses](./ai-docs/src/08_migration/01_namewrapper/LLMS.md)**: Reading a wrapped name's fuses, wrapping and unwrapping, burning fuses, and syncing NameWrapper expiries.
- **[Migrating names to ENSv2](./ai-docs/src/08_migration/02_migration/LLMS.md)**: Whether a name can migrate and what blocks it, planning a migration with its records, and resuming one.
- **[ENSv1 operations](./ai-docs/src/08_migration/03_ensv1-operations/LLMS.md)**: The manager, TTL and reclaim of ENSv1 names, which ENSv2 names do not have.

## Handling errors

Promise functions reject with an ensforge error, and Effect functions fail with the same instance. There is one
error class per family, and each has a tagged `reason` for the specific failure:

| Family               | What failed                                                                   |
| -------------------- | ----------------------------------------------------------------------------- |
| `ChainError`         | The RPC transport, a reverted call or transaction, receipts                   |
| `ConfigError`        | The client's setup: chain, deployment, transports, options, indexer           |
| `InputError`         | A value passed to the call: name, address, coin type, duration                |
| `NameError`          | The name's state: not registered, expired, wrapped, locked, not migrated      |
| `ResolverError`      | No resolver, a missing record, an unsupported profile, records kept elsewhere |
| `GatewayError`       | A CCIP-Read (EIP-3668) gateway request or answer                              |
| `AuthorizationError` | The signer may not make the change: not the owner, missing roles, a fuse      |
| `WalletError`        | The wallet: none configured, the user rejected, wrong chain, low balance      |
| `PlanError`          | A write plan: stale, for another chain or account, not found                  |
| `RegistrationError`  | Commit-reveal steps, the duration, the payment token                          |
| `IndexerError`       | An indexer read: unsupported, unavailable, rate limited, behind               |
| `DnsError`           | Importing or proving a DNS name (DNSSEC)                                      |
| `MigrationError`     | Migrating a name from ENSv1 to ENSv2                                          |
| `HcaError`           | Hidden contract accounts, their executors and sessions                        |

- Narrow on the family's `_tag` (`"ResolverError"`), then on `reason._tag` (`"RecordNotFound"`). Each family has a
  guard that works across duplicate copies of the package, such as `ResolverError.isResolverError`.
  `EnsforgeError.isEnsforgeError` recognises every family.
- Every error has `code` (a stable string such as `"RECORD_NOT_FOUND"`), `shortMessage`, `hint` (what to do),
  `isRetryable`, `details` (the cause's message, URLs redacted), `docsUrl` and `version`. `message` holds all of
  them in viem's layout. Context fields say where it happened when known: `operation`, `ensName`, `chainId`,
  `account`, `contract`, `functionName`, `planId` and `step`.
- Tags and codes change only in a major release.
- `isRetryable` is true for `RpcRequestFailed`, `RpcTimeout`, `RateLimited`, `TransactionReplaced`, `NonceConflict`,
  `GatewayRequestFailed`, `IndexerUnavailable`, `IndexerRateLimited`, `IndexerBehind`, `CommitmentTooNew` and
  `HcaBundlerRejected`. Everything else fails the same way again.
- Record and primary-name reads answer `null` for missing data. Pass `strict: true` to get a `ResolverError` instead.
- A cancelled Promise call rejects with `signal.reason`, not an ensforge error.
- In the Effect API, catch with `Effect.catchTag("ResolverError", …)`, `Effect.catchReason("ResolverError",
  "RecordNotFound", …)` or `Effect.catchReasons("ResolverError", { … })`.

### Handling errors by family and reason

Narrow a rejection on the family's `_tag`, then on `reason._tag`, and fall
back to the fields every ensforge error shares. Rethrow what ensforge did not
raise.

```ts
import { type Ensforge, EnsforgeError, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  try {
    // `strict` turns a missing resolver or record into a `ResolverError`, so
    // the catch block sees every reason the lookup can fail.
    const address = await Records.getAddress(ens, { name, strict: true })

    return { _tag: "Resolved", address } as const
  } catch (error) {
    // Anything else is a bug in this code, not a lookup failure.
    if (!EnsforgeError.isEnsforgeError(error)) throw error

    // `_tag` names the family. TypeScript narrows `error` and its `reason`.
    if (error._tag === "ResolverError") {
      switch (error.reason._tag) {
        case "ResolverNotFound":
          return { _tag: "NoResolver" } as const
        case "RecordNotFound":
          return { _tag: "NoAddress" } as const
      }
    }
    if (error._tag === "InputError" && error.reason._tag === "InvalidName") {
      return { _tag: "InvalidName" } as const
    }

    // Every family has the same fields. `isRetryable` is true for failures that
    // can pass on a second try, such as an RPC timeout. `shortMessage` and
    // `hint` are written for people; `code` is stable for logs and metrics, and
    // `message` holds the full report with the docs URL and the version.
    return {
      _tag: "Failed",
      code: error.code,
      retryable: error.isRetryable,
      message: error.shortMessage,
      hint: error.hint
    } as const
  }
}
```

### More examples

- **[Retrying failures that can pass on a second try](./ai-docs/src/09_errors/10_retrying.ts)**:
  Retry a call only when its error says `isRetryable`, with a growing delay.
  Every other failure, such as a missing record or a revert, fails the same
  way again, so it is thrown at once.

## Using ensforge with React

`@ensforge/react` has React hooks over the sdk's reads and writes. Install it with the sdk and its peers:

```sh
pnpm add @ensforge/react @ensforge/sdk effect viem react
```

Wrap the app in `EnsforgeProvider` with an `Ensforge` client. Hooks below it read and write with that client, share
one cache of reads, and refresh reads after writes. A hook takes the options of the sdk function it mirrors:
`useRecords` takes the options of `Records.get`, and `useSetRecords` sends the options of `Records.set`.

- Read hooks return `data`, `error`, `status`, `isLoading`, `isRefreshing` and `refresh`.
- Write hooks return `send`, `sendAsync`, `status`, `isPending`, `data`, `error`, `steps` and `reset`.
- `error` is the sdk's typed error, the value its Promise API rejects with.
- For a wagmi app, make the client with `fromConfig(config)` from `@ensforge/sdk/Wagmi`. It follows the
  connected wallet and account.
- Hooks need React 19. Hook modules are client modules (`"use client"`); `Prefetch` and the `*Reads` definitions have
  no React code and run on the server.

### Providing a client

Wrap the app in `EnsforgeProvider` once, near the root. Every hook below it
reads and writes with its client and shares one cache of reads.

```ts
import { EnsforgeProvider, useName } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

// A component reads with a hook. It never makes a client of its own.
const Owner = (props: { readonly name: string }) => {
  const { data, error, isLoading } = useName({ name: props.name })

  if (isLoading) return "Loading"
  // `error` is the error the sdk's Promise API rejects with, such as an
  // `InputError` (`InvalidName`) for a name that does not normalize.
  if (error !== undefined) return `Could not read ${props.name}: ${error.message}`

  return `${props.name} is owned by ${data?.owner ?? "nobody"}`
}

// Make the client once, at module level, with `Ensforge.make`: the provider
// keeps its cache across renders, and a client for the same chain, account and
// indexer reuses the cached reads.
export const program = async (ens: Ensforge.Ensforge, name: string) =>
  // `defaults` sets the freshness of every read below. A hook can set its own.
  createElement(
    EnsforgeProvider,
    { client: ens, defaults: { staleTime: "30 seconds" } },
    createElement(Owner, { name })
  )
```

- **[Reading with hooks](./ai-docs/src/10_react/01_reading/LLMS.md)**: Named read hooks, any read with useRead, Suspense, paged lists and live names.
- **[Writing with hooks](./ai-docs/src/10_react/02_writing/LLMS.md)**: Named write hooks, any write with useWrite, progress, and reviewing a plan before the wallet prompt.
- **[Server rendering](./ai-docs/src/10_react/03_server-rendering/LLMS.md)**: Prefetch reads on the server, send them to the browser, and render them there without reading again.

### More examples

- **[Reading with Effect Atom](./ai-docs/src/10_react/10_effect-atom.ts)**:
  The hooks are built on Effect Atom. `EnsforgeAtom.read` gives the same atom
  a hook reads, for apps that use Effect Atom directly. `EnsforgeAtom` follows
  `effect/reactivity`, which is unstable, so it may change in a minor release.

## Using the contracts package

`@ensforge/contracts` holds the data ensforge calls ENS with, for any viem code: the ABIs, the deployment addresses,
and the roles, interface IDs and fuses the calls take. It has no runtime dependency but `viem`, and no Effect.

```sh
pnpm add @ensforge/contracts viem
```

- `Abis` holds viem-ready `as const` ABIs, grouped by `v1`, `v2`, `shared`, `basenames`, `celonames`, `durin`,
  `namespace` and `safe`. Each group's `interfaces` holds trimmed ABIs of the interfaces callers code against.
- `Deployments` holds the addresses of ENSv1 and ENSv2 on mainnet (`Deployments.mainnet`) and Sepolia
  (`Deployments.sepolia`), the L2 namespaces they resolve, and lookups: `get`, `describe`, `namespaceOf`.
- `Roles` holds the ENSv2 role bitmaps, `InterfaceIds` the ERC-165 interface IDs, and `Fuses` the NameWrapper fuses.
- `VerifiableProxy` predicts the addresses ENSv2's VerifiableFactory deploys. `HcaSession` (unstable) builds the
  EIP-712 session approval an HCA owner signs.
- `Deployments.defineUnsafe` checks a custom profile, such as a fork or a devnet, and `Deployments.issues` lists its
  problems without throwing. Pass a profile to the sdk as `Ensforge.make({ chain, deployment })`.

### Calling ENS with viem

Pass an ABI from `Abis` and an address from the deployment to viem. The ABIs
are `as const`, so viem types the function names, arguments and results.

```ts
import { Abis } from "@ensforge/contracts"
import { Ensforge } from "@ensforge/sdk"
import { namehash } from "viem"
import { readContract } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Without the sdk, use `createPublicClient({ chain: mainnet, transport })`
  // and `Deployments.mainnet`. Here the sdk's client gives both: the viem client
  // it reads with, and the deployment of its chain (a devnet in this example).
  const client = Ensforge.viemClient(ens)
  const registry = ens.deployment.v1?.contracts.registry
  if (registry === undefined) throw new Error("The deployment has no ENSv1 registry")

  const node = namehash(name)
  // ENSv1's registry: the name's owner and resolver.
  const [owner, resolver] = await Promise.all([
    readContract(client, { address: registry, abi: Abis.v1.ensRegistry, functionName: "owner", args: [node] }),
    readContract(client, { address: registry, abi: Abis.v1.ensRegistry, functionName: "resolver", args: [node] })
  ])
  // A resolver profile's ABI from `Abis.shared`: ENSv1 and ENSv2 resolvers
  // share it.
  const url = await readContract(client, {
    address: resolver,
    abi: Abis.shared.textResolver,
    functionName: "text",
    args: [node, "url"]
  })

  return { owner, resolver, url }
}
```

### More examples

- **[Looking up deployments](./ai-docs/src/11_contracts/10_deployments.ts)**:
  Read ENS addresses from the built-in profiles, name an address you meet,
  and check a custom profile for a fork or a devnet.
- **[Reading ENSv2 roles](./ai-docs/src/11_contracts/20_roles.ts)**:
  ENSv2 registries keep roles as bitmaps per resource and account. Read the
  bitmap with the registry's ABI, then test it against `Roles`.
- **[Checking what a resolver supports](./ai-docs/src/11_contracts/30_interface-ids.ts)**:
  Ask a resolver which profiles it implements with ERC-165 before calling it.
  `InterfaceIds` has the IDs of the resolver profiles and of ENSv2's contracts.

## Testing an application

`@ensforge/testing` runs an application's tests on a local ENS devnet, on the owner's
[`devnet`](https://www.npmjs.com/package/devnet) package and anvil. The package is unstable: its API can change in any
release.

```sh
pnpm add -D @ensforge/testing @ensforge/sdk devnet effect viem
```

- `EnsDevnet` declares the devnets: `Mainnet` (ENS as on mainnet), `Sepolia`, `V1Live` (ENSv1 before ENSv2), `L2`
  (`Mainnet` with Base, Optimism, Linea and Celo) and `Indexed` (`Mainnet` on chain ID 1, for an indexer).
- Point devnet's Vitest plugin at a declaration: `devnet({ config: "./test/devnet.ts", export: "Mainnet" })`, with
  `export { Mainnet } from "@ensforge/testing/EnsDevnet"` in `test/devnet.ts`. Then `devnetTest(Mainnet)` from
  `devnet/vitest` gives each test the chain as `l1`.
- Each devnet seeds name states, called fixtures. Select one with `l1.fixtures.byId("v1.wrapped")`, by tags with
  `where` and `one`, or by catalog case with `forCase`.
- `DevnetClient.make(l1)` is an ensforge client on the devnet, with no public RPC fallback. `DevnetClient.layer(l1)`
  provides it to the Effect API.
- `Accounts` holds the dev accounts the fixtures belong to, such as `Accounts.alice`.
- `NameArbitrary` holds name arbitraries for property tests.
- The first run deploys ENS and seeds every fixture, then caches the state in `.devnet/cache`. Later runs load it.

The examples below are test bodies: the AI docs run each one with `DevnetClient.make(l1)` and a fixture's name.

### Reading a fixture in a test

A test selects a seeded name state and reads it with a devnet client. In a
Vitest file, this body runs inside `devnetTest(Mainnet)`:
`test("…", async ({ l1 }) => { const fixture = await l1.fixtures.byId("records.v1"); … })`.

```ts
import { type Ensforge, Name, Records } from "@ensforge/sdk"
import { Accounts } from "@ensforge/testing"

// `ens` is `DevnetClient.make(l1)`, and `name` is the fixture's name.
export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [state, eth] = await Promise.all([Name.get(ens, { name }), Records.getAddress(ens, { name })])

  // Fixtures are seeded by the named dev accounts, so a test compares with
  // them instead of hard-coding addresses.
  if (state.owner !== Accounts.alice.address) throw new Error(`${name} should be Alice's`)
  if (eth !== Accounts.alice.address) throw new Error(`${name} should point to Alice`)

  return { kind: state.kind, owner: state.owner }
}
```

### More examples

- **[Writing as a dev account](./ai-docs/src/12_testing/10_writing-as-an-account.ts)**:
  Sign as the account a fixture belongs to. A dev account is a local viem
  account, so a client made with it signs through the devnet's RPC. Each test
  runs in a snapshot that is reverted afterwards.
- **[Property tests over names](./ai-docs/src/12_testing/20_name-arbitraries.ts)**:
  `NameArbitrary` generates names users type, including ones normalization
  changes. Check an application's own name handling against them, with
  `it.prop` from `@effect/vitest` or with `Arbitrary.checkEffect`.

## Running in production

- RPC: pass `transports` for every chain you read, the ENS chain and the L2s whose names you read (Base, OP Mainnet,
  Arbitrum, Linea, Scroll, Polygon, Celo, World Chain). A chain without one uses its public RPC, which is rate
  limited. `publicRpc: false` turns the fallback off: the ENS chain without a transport then makes `Ensforge.make`
  throw `ConfigError` (`ChainNotConfigured`). A strict read of a name on an L2 without a transport fails with the same
  error.
- Batching: concurrent contract reads on one chain share a multicall (`batch.multicall`, on by default, 16,384
  calldata bytes per batch, no wait). Make one client and share it, so reads share batches.
- CCIP-Read: on by default. `ccipRead.gatewayUrls` replaces the Universal Resolver's batch gateways. `ccipRead: false`
  turns off-chain lookups off; a read that needs one fails with `ConfigError` (`CcipReadDisabled`).
- Indexers: `Indexer` reads need `Ensforge.make({ indexer })`. `IndexerBigname.make()` serves mainnet and Sepolia,
  snapshots (`at`) and `safe`/`finalized` finality. `IndexerGoldsky.make()` serves mainnet's latest state and
  Basenames. `IndexerFallback.make([...])` asks the next indexer when one is unavailable, rate limiting, behind or
  does not serve the read.
- Caching: the sdk keeps no record cache. A client remembers where a name lives for a minute and forgets it after a
  write that touched the name. Cache answers in the application under `Ensforge.cacheKey(ens)`, and drop the names
  in `result.plan.touches` after `Write.send`. The key has the chain and its deployment, the signer's account, the
  indexer and the block tag, but not `transports`, `ccipRead` or `gateways`. It holds the indexer's whole `url`, so pass
  API keys in `headers`. `IndexerBigname.make({ cache: true })` revalidates indexer reads with
  ETags.
- Cancelling: Promise functions that make requests take `signal`. An aborted call rejects with `signal.reason` and stops its
  requests. In the Effect API, interrupt the fiber instead.
- Blocks: reads take `blockNumber` or `blockTag` (`"latest"`, `"safe"`, `"finalized"`, …). The client's `blockTag`
  sets the default. A block applies to the ENS chain: a name on an L2 is read at the L2's latest block, except with
  `blockNumber`, which keeps the read on the ENS chain. Writes are always planned at the latest block.
- Testing: run the app's tests on the ENS devnet of `@ensforge/testing`, with `DevnetClient.make(l1)` as the client.

- **[Configuring RPC for production](./ai-docs/src/13_production/10_rpc.ts)**:
  Give a transport for every chain the application reads, turn off the public
  RPC fallback so a missing one fails at startup, and tune batching and
  CCIP-Read gateways where the defaults do not fit.
- **[Choosing an indexer](./ai-docs/src/13_production/20_indexers.ts)**:
  Read lists the chain cannot answer through bigname, and fall back to
  Goldsky when bigname is down, rate limiting, behind, or does not serve the
  read.
- **[Caching reads in the application](./ai-docs/src/13_production/30_caching.ts)**:
  ensforge reads the chain on every call. Cache what your pages show under
  `Ensforge.cacheKey`, so two accounts never share an answer, and drop the
  names a write touched once it is sent.
- **[Cancelling a read](./ai-docs/src/13_production/40_cancelling.ts)**:
  Pass an `AbortSignal` as `signal`. An aborted call rejects with
  `signal.reason` and stops its requests. Use it to drop a lookup the user no
  longer waits for, or to bound how long a call may take.
- **[Reading at a block](./ai-docs/src/13_production/50_block-options.ts)**:
  Pin reads to one block number so several calls see the same state, or read
  at the `finalized` tag when the answer must not change with a reorg.

## The Effect API

`@ensforge/sdk/effect` has the same modules and names as `@ensforge/sdk`. Use it only when the application is written
with Effect.

- Each asynchronous function returns an `Effect` that needs the `Ensforge` service instead of taking the client
  first: `Records.get({ name })`, not `Records.get(ens, { name })`. Pure functions and write constructors are the
  same functions in both APIs.
- Provide the service once at the entry point: `Ensforge.layer(options)`, `Ensforge.layerViem(client, options)`,
  `Wagmi.layer(config)` (from `@ensforge/sdk/effect/Wagmi`), or `Layer.succeed(Ensforge.Ensforge, ens)` for a client
  you already made. The service's value is the Promise API's client.
- Failures are in the error channel, as the same classes the Promise API rejects with. Reads fail with
  `EnsforgeError`, the union of every family; writes name their own families. Catch a
  family with `Effect.catchTag`, its reasons with `Effect.catchReason` and `Effect.catchReasons`. Retry with
  `Effect.retry({ while: (error) => error.isRetryable })`.
- Cancel by interrupting the fiber. The Effect functions take no `signal`.
- Watching is a `Stream`: `Name.watch` and `Event.watch`. `Indexer.paginate` pages through an indexer list.
- Writes are values. `Write.send(write)` and `Write.prepare(write)` take one write, a tuple of writes planned in order
  as one plan, or (`send`) a prepared plan.
- In tests, provide `DevnetClient.layer(l1)` from `@ensforge/testing` and run with `it.effect` from `@effect/vitest`.

- **[Providing the client with a layer](./ai-docs/src/14_effect-api/10_providing-the-client.ts)**:
  Every function of `@ensforge/sdk/effect` needs the `Ensforge` service.
  Build it with `Ensforge.layer` at the application's entry point and provide
  it once.
- **[Handling typed errors](./ai-docs/src/14_effect-api/20_typed-errors.ts)**:
  Effect functions fail with the same error classes the Promise API rejects
  with, in the error channel. Catch a family with `Effect.catchTag`, its
  reasons with `Effect.catchReason` or `Effect.catchReasons`, and retry what
  `isRetryable` marks.
- **[Composing writes](./ai-docs/src/14_effect-api/30_composing-writes.ts)**:
  Writes are values: making one sends nothing. Pass several to
  `Write.prepare` or `Write.send` as a tuple and ensforge merges them into one
  plan. A wallet with atomic EIP-5792 bundles gets its steps as one bundle.

## Upgrading existing code

Code written for ensforge 1.2 calls methods on the client (`ens.record.get(...)`) and may import `@ensforge/hca`.
The guide below maps each 1.2 call to its 1.3 replacement.

- **[Upgrading from 1.2](./ai-docs/src/15_upgrading/01_from-1-2/LLMS.md)**: Every 1.2 call mapped to its 1.3 replacement: the client, module functions, writes, errors, HCA, React and contracts.
