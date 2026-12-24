/**
 * Hidden contract accounts (HCAs): the smart account ENS gives each owner. Read and verify an account, send any write
 * as it with `Hca.route`, and deploy, upgrade and fund it.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, isAddress } from "viem"

import type * as ChainError from "./ChainError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as HcaError from "./HcaError.ts"
import type * as HcaExecutor from "./HcaExecutor.ts"
import type * as HcaSession from "./HcaSession.ts"
import type * as InputError from "./InputError.ts"
import { lazyRoute } from "./internal/hca/lazyRoute.ts"
import * as reads from "./internal/hca/reads.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as Plan from "./Plan.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

const AddressSchema = Schema.String.pipe(
  Schema.refine((s): s is Address => isAddress(s, { strict: false }), { expected: "an address" })
)

/**
 * Aborts a Promise call: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * A check an existing HCA fails, which makes it unsafe to use.
 *
 * **Details**
 *
 * - `address-mismatch`: the address is not the one the HCA factory derives for the owner.
 * - `owner-unavailable`: the account reports no owner.
 * - `owner-mismatch`: the account reports another owner than the one asked about.
 * - `unknown-account`: its `accountId()` is not the standalone single-owner HCA's.
 * - `untrusted-implementation`: the HCA's VerifiableFactory does not vouch for it, or it runs an implementation that
 *   is neither the deployment's nor approved in the upgrade set.
 * - `not-certified`: the factory does not certify the account's owner.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Problem =
  | "address-mismatch"
  | "owner-unavailable"
  | "owner-mismatch"
  | "unknown-account"
  | "untrusted-implementation"
  | "not-certified"

/**
 * An HCA, deployed or predicted, and what its checks found.
 *
 * **Details**
 *
 * A Schema class: apps can store it and send it between processes. An undeployed account has `deployed: false`,
 * no `implementation`, and a session nonce of `0n`. `problems` is empty for an account that is safe to use.
 *
 * **Example** (An undeployed account)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * const account = new Hca.Account({
 *   address: "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8",
 *   owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
 *   deployed: false,
 *   authorizedOwner: null,
 *   accountId: null,
 *   implementation: null,
 *   initialImplementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4",
 *   sessionNonce: 0n,
 *   upgradeSet: "0x85E115F5b43c72e2BA4419a9A95e325dB18431c2",
 *   problems: []
 * })
 *
 * account.deployed // => false
 * ```
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export class Account extends Schema.Class<Account>("@ensforge/sdk/Hca/Account")({
  address: AddressSchema,
  /** The owner the account reports, or the owner asked about for an undeployed one. */
  owner: Schema.NullOr(AddressSchema),
  deployed: Schema.Boolean,
  /** The owner the HCA factory certifies for the account. */
  authorizedOwner: Schema.NullOr(AddressSchema),
  /** The account's `accountId()`. */
  accountId: Schema.NullOr(Schema.String),
  /** The implementation the HCA's VerifiableFactory vouches for. */
  implementation: Schema.NullOr(AddressSchema),
  /** The implementation the deployment's HCAs start with. */
  initialImplementation: AddressSchema,
  /** The nonce sessions are signed against; revoking sessions increments it. */
  sessionNonce: Schema.BigInt,
  /** The set of implementations HCAs may upgrade to. */
  upgradeSet: AddressSchema,
  problems: Schema.Array(Schema.Literals([
    "address-mismatch",
    "owner-unavailable",
    "owner-mismatch",
    "unknown-account",
    "untrusted-implementation",
    "not-certified"
  ]))
}) {}

/**
 * Types of `Hca.get`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace get {
  /**
   * Which HCA to read: by `address`, or `owner`'s. Without either, the client's account's HCA.
   *
   * **Details**
   *
   * With both, the account at `address` is checked against `owner`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly address?: Address | undefined
    readonly owner?: Address | undefined
  }

  /**
   * What the HCA reads fail with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | HcaError.HcaError
    | InputError.InputError
    | WalletError.WalletError
    | ConfigError.ConfigError
    | ChainError.ChainError
}

/**
 * Reads an HCA: its owner, implementation, session nonce, and the problems its checks find.
 *
 * **Details**
 *
 * Reads only: an account with problems is returned with them. Use `Hca.verify` to fail instead. The account's
 * implementation is the one its VerifiableFactory vouches for, never what the account reports itself.
 *
 * **Example** (Reading the signer's HCA)
 *
 * ```ts
 * import { Ensforge, Hca } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const account = await Hca.get(ens)
 * console.log(account.address, account.deployed, account.problems)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption = {}): Promise<Account> =>
  run(Effect.map(reads.get(ens, options), (fields) => new Account(fields)), options)

/**
 * Reads an HCA like `Hca.get`, and fails with `HcaError` (`HcaNotVerified`) when its checks find a problem.
 *
 * **Example** (Using an HCA only once it is verified)
 *
 * ```ts
 * import { Ensforge, Hca } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const account = await Hca.verify(ens, { owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const verify = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption = {}): Promise<Account> =>
  run(Effect.map(reads.verify(ens, options), (fields) => new Account(fields)), options)

/**
 * Types of `Hca.predictAddress`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace predictAddress {
  /**
   * Whose HCA: `owner`, or the client's account.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly owner?: Address | undefined
  }
}

/**
 * The address of an owner's HCA, deployed or not.
 *
 * **Details**
 *
 * Computed without reading the chain: the CREATE2 address of the proxy the HCA factory deploys through its own
 * VerifiableFactory (`Deployments.V2.verifiableFactories.hcas`), which is not always the deployment's general one.
 *
 * **Example** (Predicting an owner's HCA)
 *
 * ```ts
 * import { Ensforge, Hca } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const address = await Hca.predictAddress(ens, { owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const predictAddress = (
  ens: Ensforge.Ensforge,
  options: predictAddress.Parameters & SignalOption = {}
): Promise<Address> => run(reads.predictAddress(ens, options), options)

/**
 * The HCA's ERC-4337 deposit on the EntryPoint, in wei: what pays for its UserOperations when no paymaster does.
 *
 * **Details**
 *
 * The EntryPoint holds deposits for any address, so an HCA that is not deployed yet can have one.
 *
 * **Example** (Reading the signer's HCA deposit)
 *
 * ```ts
 * import { Ensforge, Hca } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const deposit = await Hca.getDeposit(ens)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getDeposit = (ens: Ensforge.Ensforge, options: get.Parameters & SignalOption = {}): Promise<bigint> =>
  run(reads.getDeposit(ens, options), options)

/**
 * Types of `Hca.getUpgrade`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getUpgrade {
  /**
   * The HCA, and the implementation it would upgrade to.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = get.Parameters & { readonly implementation: Address }

  /**
   * Whether the HCA can upgrade.
   *
   * **Details**
   *
   * `reason` is `"approved"` when it can, `"not-approved"` when the upgrade set does not approve the implementation
   * or the implementation does not accept the current one, `"same"` when the HCA runs it already, and `null` when the
   * HCA is not deployed.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    readonly allowed: boolean
    /** The implementation the HCA runs now. */
    readonly current: Address | null
    readonly reason: "approved" | "not-approved" | "same" | null
  }
}

/**
 * Whether an HCA can upgrade to an implementation, as `Hca.upgrade` checks it.
 *
 * **Example** (Checking an upgrade)
 *
 * ```ts
 * import { Ensforge, Hca } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const { allowed, reason } = await Hca.getUpgrade(ens, { implementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getUpgrade = (
  ens: Ensforge.Ensforge,
  options: getUpgrade.Parameters & SignalOption
): Promise<getUpgrade.Value> => run(reads.getUpgrade(ens, options), options)

/**
 * Types of `Hca.route`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace route {
  /**
   * How the route sends a write as the owner's HCA.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Tried in order; the first whose capabilities fit the write sends it. `[HcaExecutor.owner()]` by default. */
    readonly executors?: ReadonlyArray<HcaExecutor.HcaExecutor<any>> | undefined
    /** Signs executions with a session key instead of the owner. */
    readonly session?: HcaSession.Session | undefined
    /**
     * `"auto"` moves what the HCA lacks from the owner first; `"none"` fails when it lacks it. `{ deadline }` is
     * `"auto"` with the seconds an ERC-2612 permit stays valid (3600 by default). `"auto"` by default.
     */
    readonly funding?: "auto" | "none" | { readonly deadline?: number | undefined } | undefined
  }
}

/**
 * A route that sends a write's calls as the signer's HCA: `Write.send(ens, write, { via: Hca.route() })`.
 *
 * **Details**
 *
 * - Routes are never implicit: a write goes through the HCA only when `via` names this route.
 * - The first executor whose capabilities fit sends each execution. `HcaExecutor.owner()`, the default, has the owner
 *   send `executeByOwner` transactions. An undeployed HCA is deployed first.
 * - With `funding: "auto"`, a write that spends tokens the HCA lacks moves the shortfall from the owner: an ERC-2612
 *   permit the owner signs while the write prepares, spent by the first execution, when the executor sends; else a
 *   `transfer` the owner sends first, as with `HcaExecutor.owner()`.
 * - The route's error type includes the errors of the executors passed.
 *
 * **Example** (Setting records as the HCA)
 *
 * ```ts
 * import { Ensforge, Hca, Records, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * await Write.send(ens, Records.set({ name: "nick.eth", texts: { url: "https://ens.domains" } }), {
 *   via: Hca.route()
 * })
 * ```
 *
 * @stability stable
 * @category routes
 * @since 1.3.0
 */
export function route<E>(
  options: route.Options & { readonly executors: ReadonlyArray<HcaExecutor.HcaExecutor<E>> }
): Write.Write.Via<HcaError.HcaError | E>
export function route(options?: route.Options): Write.Write.Via<HcaError.HcaError>
export function route(options?: route.Options): Write.Write.Via<unknown> {
  return lazyRoute(options)
}

/**
 * Types of `Hca.execute`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace execute {
  /**
   * The calls the HCA makes, in order, atomically.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly calls: ReadonlyArray<Plan.Call>
  }
}

/**
 * Makes arbitrary calls from the HCA, in order and atomically.
 *
 * **Details**
 *
 * Without `via`, the owner sends the calls as one `executeByOwner` transaction, deploying the HCA first when needed.
 * With `via: Hca.route(…)`, the route's executor runs them. The HCA makes plain calls only: it never delegatecalls.
 *
 * The HCA's own ETH pays the calls' value. When the owner's wallet sends the calls, it adds what the HCA lacks.
 *
 * **Example** (Sending ETH from the HCA)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * const write = Hca.execute({
 *   calls: [{ to: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539", data: "0x", value: 1n }]
 * })
 *
 * write.operation // => "Hca.execute"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const execute = (options: execute.Options): Write.Write<void, HcaError.HcaError> =>
  writes.lazy(
    "Hca.execute",
    options,
    () => import("./internal/hca/execute.ts").then((planner) => planner.execute(options))
  ) as Write.Write<void, HcaError.HcaError>

/**
 * Deploys the signer's HCA through the HCA factory, and returns its address.
 *
 * **Details**
 *
 * The signer sends the factory's `deploy`, which returns the existing HCA when it is deployed already. Routes and
 * session revocation deploy an undeployed HCA themselves.
 *
 * **Example** (Deploying the signer's HCA)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * Hca.deploy().operation // => "Hca.deploy"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy = (): Write.Write<{ readonly address: Address }, HcaError.HcaError> =>
  writes.lazy(
    "Hca.deploy",
    undefined,
    () => import("./internal/hca/accountWrites.ts").then((planner) => planner.deploy())
  ) as Write.Write<{ readonly address: Address }, HcaError.HcaError>

/**
 * Types of `Hca.upgrade`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace upgrade {
  /**
   * The implementation to upgrade to.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly implementation: Address
  }
}

/**
 * Upgrades the signer's HCA to an implementation the upgrade set approves.
 *
 * **Details**
 *
 * Fails with `HcaError` (`HcaUpgradeNotAllowed`) before anything is sent when `Hca.getUpgrade` refuses it or the
 * HCA is not deployed.
 *
 * **Example** (Upgrading the signer's HCA)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * Hca.upgrade({ implementation: "0x116F462FA078ec0009e9b25DCd60309E70aaC4F4" }).operation // => "Hca.upgrade"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade = (options: upgrade.Options): Write.Write<void, HcaError.HcaError | InputError.InputError> =>
  writes.lazy(
    "Hca.upgrade",
    options,
    () => import("./internal/hca/accountWrites.ts").then((planner) => planner.upgrade(options))
  ) as Write.Write<void, HcaError.HcaError | InputError.InputError>

/**
 * Types of `Hca.addDeposit`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace addDeposit {
  /**
   * The wei to deposit, and for which HCA: `address`, or the signer's.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly amount: bigint
    readonly address?: Address | undefined
  }
}

/**
 * Adds to an HCA's deposit on the ERC-4337 EntryPoint, from the signer.
 *
 * **Details**
 *
 * Works for an HCA that is not deployed yet.
 *
 * **Example** (Funding the signer's HCA deposit)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * Hca.addDeposit({ amount: 10n ** 16n }).operation // => "Hca.addDeposit"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const addDeposit = (options: addDeposit.Options): Write.Write<void, HcaError.HcaError> =>
  writes.lazy(
    "Hca.addDeposit",
    options,
    () => import("./internal/hca/accountWrites.ts").then((planner) => planner.addDeposit(options))
  ) as Write.Write<void, HcaError.HcaError>

/**
 * Types of `Hca.withdrawDeposit`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace withdrawDeposit {
  /**
   * Where the wei goes, and how much.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly to: Address
    readonly amount: bigint
  }
}

/**
 * Withdraws from the signer's HCA deposit on the ERC-4337 EntryPoint.
 *
 * **Details**
 *
 * Only the HCA itself can withdraw, so the owner sends it as an `executeByOwner` call. An HCA that is not deployed
 * yet is deployed first.
 *
 * **Example** (Withdrawing the deposit to the owner)
 *
 * ```ts import.meta.vitest
 * import { Hca } from "@ensforge/sdk"
 *
 * const write = Hca.withdrawDeposit({ to: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539", amount: 10n ** 16n })
 *
 * write.operation // => "Hca.withdrawDeposit"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const withdrawDeposit = (options: withdrawDeposit.Options): Write.Write<void, HcaError.HcaError> =>
  writes.lazy(
    "Hca.withdrawDeposit",
    options,
    () => import("./internal/hca/accountWrites.ts").then((planner) => planner.withdrawDeposit(options))
  ) as Write.Write<void, HcaError.HcaError>
