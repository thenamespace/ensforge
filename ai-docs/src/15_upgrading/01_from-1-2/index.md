---
title: "Upgrading from 1.2"
description: "Every 1.2 call mapped to its 1.3 replacement: the client, module functions, writes, errors, HCA, React and contracts."
---

Use this map to move code from ensforge 1.2 to 1.3. Rewrite each call site, then run the project's type checker and
tests. Check any shape not listed here against the installed source.

## Packages

- Install `@ensforge/sdk`, `@ensforge/react` and `@ensforge/contracts` at 1.3 together.
- Peers: `effect` ^4.2.1 (was ^4.1.4), `viem` ^2.57.0, optional `wagmi` 3 only (was >=2.14). Node.js >= 22.19.0.
- Remove `@ensforge/hca`. Its exports are in `@ensforge/sdk`.
- Entry points are `@ensforge/sdk`, `@ensforge/sdk/effect` and `@ensforge/sdk/<Module>`. `@ensforge/sdk/actions`,
  `/extension`, `/indexer` and `/wagmi` are gone. Wagmi is `fromConfig` from `@ensforge/sdk/Wagmi`.

## The client and calls

- `Ensforge.create(o).extend(ensActions())` → `Ensforge.make(o)`. The client has no methods and no `extend`.
- `Ensforge.from(viemClient)` → `Ensforge.fromViem(viemClient, options?)`. `Ensforge.fromWagmi(config)` →
  `fromConfig(config)` from `@ensforge/sdk/Wagmi`. `ens.client(id)` → `Ensforge.viemClient(ens, { chainId: id })`.
- Read: `ens.<group>.<fn>(o)` or `Actions.<group>.<fn>(client, o)` → `<Module>.<fn>(ens, o)`. Functions take an
  `Ensforge` client only, never a bare viem client.
- Write: `ens.<group>.<fn>(o)` and `<fn>Sync(o)` → `Write.send(ens, <Module>.<fn>(o), sendOptions?)`. The write
  constructor takes no client.
- Groups → modules: `name` → `Name`, `record` → `Records`, `resolver` → `Resolver`, `primaryName` → `PrimaryName`,
  `registration` → `Registration`, `subname` → `Subname`, `registry` → `Registry`, `role` → `Role`, `permission` →
  `Permission`, `approval` → `Approval`, `wrapper` → `Wrapper`, `migration` → `Migration`, `dns` → `Dns`, `event` →
  `Event`, `indexer` → `Indexer`, `plan` → `Write` and `Plan`.
- Renamed functions: `resolver.create` → `Resolver.deploy`, `name.getNamespace` → `Name.getLocation`
  (`Name.Namespace` → `Name.Location`, `State.namespace` → `State.location`), `primaryName.signClaim(o)` →
  `PrimaryName.signClaim(ens, o)`.
- `ens.batch(...)` and `action.request(...)` → `Promise.all([...])`. Concurrent reads share one multicall.
- `.path` is gone. `.prepare`, `.simulate`, `.estimateGas` → `Write.prepare`, `Write.simulate`, `Write.estimateGas`
  with `(ens, write)`.

## Pure helpers

Fallible pure functions return an Effect `Result` (`import * as Result from "effect/Result"`). The `…Unsafe` twin
throws, as 1.2 did.

- `Name.normalize`, `namehash`, `labelhash`, `dnsEncode`, `dnsDecode`, `parse`, `toTokenId` → `Result`; use
  `Name.normalizeUnsafe` and the other `…Unsafe` names to keep throwing. `Name.getParent(n)` →
  `Name.parseUnsafe(n).parent`.
- `CoinType.from` → `CoinType.fromInput` / `fromInputUnsafe`. `CoinType.fromChainId` → `Result`.
  `CoinType.encodeAddress` and `decodeAddress` return a `Promise`.
- `ContentHash.encode` and `decode` → `Result`, with `encodeUnsafe` and `decodeUnsafe`.
- `Duration.years`, `Duration.days` → `Registration.years`, `Registration.days`.
- `Fuse.from`, `has`, `decode` → `Wrapper.encodeFuses` (`Result`), `Wrapper.hasFuse`, `Wrapper.decodeFuses` (names).
- `Role.from(names)` → `Role.from(names, target)` (`Result`) or `Role.fromUnsafe`. `Role.has` and `Role.toNames`
  take the target (`"registry"` or `"resolver"`).

## Writes

- `Write.send` waits for one confirmation. `confirmations: 0` resolves at submission. It replaces every `…Sync`.
- Send options move to the third argument: `account`, `simulate`, `mode`, `maxBundleCalls`, `paymaster`, `via`,
  `onStep`, `confirmations`, `timeout`, `signal`.
- The result is `{ value, plan, hash, hashes, receipts, bundleId }`. `value` is the write's own result:
  `Resolver.deploy` → `{ resolver }`, `Registry.deploy` → `{ registry }`, `Registration.register` →
  `{ secret, commitments, names: [{ name, tokenId, expiry }], paid }`, `Registration.renew` →
  `{ names: [{ name, expiry }], paid }`.
- `plan.send(p)` → `Write.send(ens, p)`. `plan.resume({ id })` → `Write.resume(ens, { id })`. `plan.get` →
  `Write.getProgress`. `plan.list` → `Write.listProgress`. `plan.reconcile` → `Write.reconcile`.
- `Plan.serialize`, `deserialize`, `deserializeRecord` → `Plan.toJson`, `fromJsonUnsafe`, `progressFromJsonUnsafe` (`fromJson` and `progressFromJson` return a `Result`).
  `Plan.Record` → `Plan.Progress`.
- `Write.send(ens, [a, b])` merges writes into one plan. `Write.fromCalls({ calls })` sends raw calls.
- `ens.dns.setRecords` has no 1.3 function: send the resolver's `setDNSRecords` with `Write.fromCalls`.
- Writes check permissions before signing and fail with `AuthorizationError`. A routed plan resumed without `via`
  fails with `PlanError` (`PlanRouteRequired`).

## Errors

Each 1.2 class maps to a 1.3 family with a tagged `reason`. Codes keep their strings.

- `CommitmentError` → `RegistrationError`. `NameStateError` → `NameError`. `UnauthorizedError` →
  `AuthorizationError`. `InvalidInputError` → `InputError` (`DURATION_TOO_SHORT` → `RegistrationError`).
- `NetworkError`, `TransactionError`, `ContractRevertError` → `ChainError`.
- `UserRejectedError`, `InsufficientFundsError` → `WalletError`. `WALLET_NOT_CONFIGURED` → `WalletError`.
- `NotFoundError` → `ResolverError` (resolver, record and primary-name codes), `NameError` (`REGISTRY_NOT_FOUND`),
  `PlanError` (`PLAN_NOT_FOUND`), `IndexerError` (`INDEXER_NOT_FOUND`).
- `UnsupportedError` → `RegistrationError` (`PAYMENT_TOKEN_UNSUPPORTED`), `ResolverError`
  (`RESOLVER_PROFILE_UNSUPPORTED`), `ConfigError` (`UNSUPPORTED_ON_DEPLOYMENT`), `NameError`
  (`UNSUPPORTED_PROTOCOL`), `InputError` (`UPGRADE_NOT_APPROVED`), `WalletError` (`WALLET_BATCH_UNSUPPORTED`).
- `InternalError` is gone. `Errors.*` is gone: import families from `@ensforge/sdk` and use their guards
  (`ResolverError.isResolverError`) or `EnsforgeError.isEnsforgeError`.
- `error instanceof Errors.NotFoundError && error.code === "RECORD_NOT_FOUND"` →
  `ResolverError.isResolverError(error) && error.reason._tag === "RecordNotFound"`.
- Fields: `retryable` → `isRetryable`; `error.context.name` → `error.ensName`; other context fields are on the error
  itself. `error.cause` is the reason; the underlying failure is `error.reason.cause`.
- `docsUrl` is `https://ensforge.com/docs/reference/sdk/<Family>#<reason>`, with `docsPath`. `Errors.setConfig` is
  gone.
- Effect API: `Effect.catchTag("NotFoundError", …)` → `Effect.catchTag("ResolverError", …)` or
  `Effect.catchReason("ResolverError", "RecordNotFound", …)`.

## HCA

- `import { hca } from "@ensforge/hca"` → `import { Hca } from "@ensforge/sdk"`. `{ via: hca() }` →
  `Write.send(ens, write, { via: Hca.route() })`.
- `owner()`, `bundler()`, `pimlico()`, `rhinestone()` → `HcaExecutor.owner()` and the others. `defineExecutor` →
  `HcaExecutor.make`.
- `ens.hca.get`, `verify`, `predictAddress`, `getDeposit`, `getUpgrade` → `Hca.<fn>(ens, o)`. `deploy`, `execute`,
  `upgrade`, `addDeposit`, `withdrawDeposit` → `Write.send(ens, Hca.<fn>(o))` (`Hca.deploy()` takes no options).
- `authorizeSession` → `HcaSession.authorize`, `getSession` → `HcaSession.getStatus`, `checkSessionCalls` →
  `HcaSession.checkCalls`, `revokeSessions` → `Write.send(ens, HcaSession.revokeAll())`.
- `ens.hcaAdmin.getGovernance` → `HcaGovernance.get`. `setDeploymentApproval`, `setUpgradeApproval` keep their names.
  `grantUpgradeSetRoles` → `grantRoles`, `revokeUpgradeSetRoles` → `revokeRoles`, `transferGovernance` → `transfer`,
  `renounceGovernance` → `renounce`.
- A routed plan's `account` is the HCA. `Hca.getUpgrade` returns `{ allowed, current, reason }`.

## React

- Hook names are unchanged. `useRead(Actions.record.getText, o)` → `useRead(RecordsReads.getText, o)`: each
  module's reads are in `<Module>Reads`. `useReads` takes `[read, options]` pairs.
- `useWrite(action)` → `useWrite()`. `mutate(o)` / `mutateAsync(o)` → `send(write, sendOptions?)` /
  `sendAsync(...)`. Named write hooks: `mutate(o)` → `send(o)`.
- `usePrepare(action, o)` → `usePrepare(<Module>.<fn>(o))`. `readKey` → `Read.keyOf`.
- `prefetch(registry, client, action, o)` → `Prefetch.read(prefetch, client, read, o)`. `dehydrate` →
  `Prefetch.dehydrate`. `HydrationBoundary` takes `Prefetch.DehydratedState`.
- `ensAtom`, `ensPagesAtom`, `ensWriteAtom`, `invalidate` → `EnsforgeAtom.read`, `.pages`, `.write`, `.invalidate`.
  `Freshness` → `Freshness.Freshness`.
- `@ensforge/react/atoms` and `/server` are gone. Results have no `result` field. `ReadSpec`, `ReadsResult`,
  `PageAction`, `PreparableAction` are gone.
- `useSuspenseRead` keeps a failure until `useReadErrorReset().reset()`.

## Contracts

- Subpaths `/v1`, `/v2`, `/shared`, `/namespaces`, `/v2/experimental/hca` are gone. Import `Abis`, `Deployments`,
  `Roles`, `InterfaceIds`, `Fuses`, `VerifiableProxy`, `HcaSession` from `@ensforge/contracts`.
- `ensRegistryV1Abi` → `Abis.v1.ensRegistry`; other ABIs follow the same camelCase pattern. HCA ABIs are in
  `Abis.v2`.
- `Deployments.define` → `Deployments.defineUnsafe` (throws) or `Deployments.issues` (lists problems).
- Custom profiles need `v1.contracts.root` and `v2.verifiableFactories`.
- `Roles.RegistryRole` is a key of `Roles.registry`, not a bitmap.

## Behaviour to expect

- A wildcard or off-chain name reads `status: "external"`, not `"available"`.
- `PrimaryName.set` refuses a name that is not normalized with `InputError` (`InvalidName`).
- `Permission.check` returns `{ allowed: true, via, contract, resource }`, `{ allowed: false, missing, error,
  detail }` (`error` is the `AuthorizationError` a write would fail with), or `{ allowed: null, contract, detail }`
  when the resolver's permission model cannot be read.
- `Wrapper.getFuses` returns `{ owner, fuses, burned, unknownFuses, expiry, chainId }` or `null`.
- Indexer reads answer `null` for an unknown resource; `strict: true` fails with `IndexerError` (`IndexerNotFound`).
- `MigrationError` `VerificationFailed.differences` are `{ name, field, expected, actual }` objects.
- `@ensforge/testing` is new and unstable.
