---
"@ensforge/sdk": minor
---

Rewrite the sdk around modules of functions that take the client first. The
[upgrade guide](https://ensforge.com/docs/sdk/from-1-2) maps every 1.2 call to its 1.3 form.

**The client**

- `Ensforge.make(options)` replaces `Ensforge.create(options).extend(ensActions())`. The client holds configuration
  and has no methods.
- `Ensforge.fromViem(client)` replaces `Ensforge.from`. `Wagmi.fromConfig(config)` replaces `Ensforge.fromWagmi`.
- Every read is a function of a module: `Records.getText(ens, options)` replaces `ens.record.getText(options)`.
- The entry points are `@ensforge/sdk`, `@ensforge/sdk/effect` and one per module, such as `@ensforge/sdk/Records`.
  `/actions`, `/extension`, `/indexer` and `/wagmi` are removed.
- `@ensforge/sdk/effect` has the same modules and functions, and takes the client from the `Ensforge` service.

**ENSv1 and ENSv2**

- Reads and writes work on ENSv1, ENSv2, L2 and off-chain names alike. No call asks which version a name is on.
- `Migration` moves names from ENSv1 to ENSv2, with their records. `Registry` and `Role` manage ENSv2 registries and
  EnhancedAccessControl roles. `Permission.explain` says who may do what with a name, and why.

**Writes**

- A write is a value. `Write.send(ens, Records.set(options))` replaces `ens.record.set(options)`.
- `Write.prepare`, `Write.simulate` and `Write.estimateGas` replace the `.prepare`, `.simulate` and `.estimateGas`
  properties of 1.2's actions. `Plan.preview` shows what a plan changes before it is sent.
- `Write.send` takes several writes and sends them as one plan. It uses an EIP-5792 batch when the wallet supports one,
  and follows Safe wallets to the transaction that ran.
- `Write.send` waits for one confirmation by default. Pass `confirmations: 0` to resolve once every transaction is
  submitted.
- `Write.resume` continues a stored plan, and `Write.reconcile` matches it to the chain.

**Errors**

- One class per family, such as `ResolverError`, with a tagged `reason`, such as `RecordNotFound`. Codes keep their
  1.2 strings.
- `docsUrl` links each reason to its section of the API reference.
- `Errors.*`, `hasCode`, `describe`, `fromCause` and `setConfig` are removed.

**Pure functions**

- Pure functions that can fail return an Effect `Result`, such as `Name.normalize`. Each has an `…Unsafe` twin that
  throws, as 1.2 did.
- `Registration.years` and `Registration.days` replace `Duration`. `Wrapper.encodeFuses` and `Wrapper.decodeFuses`
  replace `Fuse`.

**HCA**

- `@ensforge/hca` is part of the sdk: `Hca`, `HcaSession`, `HcaExecutor`, `HcaGovernance` and `HcaError`.
- `Write.send(ens, write, { via: Hca.route() })` sends through the owner's hidden contract account.

**Also new**

- `Records.schema`, `Records.getTyped` and `Records.setTyped` read and write records with Effect Schema types.
- `Name.watch` and `Event.watch` follow a name's changes. `Event.get` reads its history.
- `Dns.getStatus`, `Dns.diagnose` and `Dns.claim` cover DNS names.
- `AgentRegistration` verifies and writes ENSIP-25 agent registrations. It is unstable while ENSIP-25 is a draft.
- `InteropAddress` encodes ERC-7930 addresses.

**Requirements**

- Node.js 22.19 or later, `effect` 4.2.1 or later and `viem` 2.57 or later. `wagmi` is an optional peer and must be
  version 3.
- The sdk no longer depends on `@ensdomains/content-hash`, `multiformats` or `cborg`. Each non-EVM coin loads its
  address codec on first use, so `CoinType.encodeAddress` and `decodeAddress` return a `Promise`.
