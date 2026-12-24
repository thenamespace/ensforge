/**
 * Writes: what ensforge sends, as values you prepare, simulate, estimate and send, alone or merged into one plan.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Types from "effect/Types"
import type { Account, Address, Hex, TransactionReceipt } from "viem"

import type * as ChainError from "./ChainError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as GatewayError from "./GatewayError.ts"
import type * as InputError from "./InputError.ts"
import { make as makePlan } from "./internal/plan/plan.ts"
import { run } from "./internal/run.ts"
import * as writeKey from "./internal/write/key.ts"
import * as pipeline from "./internal/write/pipeline.ts"
import * as progress from "./internal/write/progress.ts"
import * as route from "./internal/write/route.ts"
import * as internal from "./internal/write/write.ts"
import type * as Plan from "./Plan.ts"
import type * as PlanError from "./PlanError.ts"
import type * as WalletError from "./WalletError.ts"

const TypeId = "~@ensforge/sdk/Write" as const

const ViaTypeId = "~@ensforge/sdk/Write/Via" as const

/**
 * A write ensforge can send: a value that becomes a plan when sent, returning `A` and failing with `E` beyond the
 * failures every send can have.
 *
 * **Details**
 *
 * Making a write sends nothing. `Write.send` plans it against current state, simulates it and sends it.
 * `Write.prepare` returns the plan without sending it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Write<out A = void, out E = never> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: { readonly _A: Types.Covariant<A>; readonly _E: Types.Covariant<E> }
  /** The public function that made it, such as `"Records.set"`. */
  readonly operation: string
}

/**
 * Types of `Write.Write`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace Write {
  /**
   * Any write.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Any = Write<any, any>

  /**
   * What sending `W` returns: a write's value, a tuple of values for a tuple of writes, nothing for a plan.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Success<W> = W extends Write<infer A, infer _E> ? A
    : W extends Plan.Plan ? void
    : W extends ReadonlyArray<unknown> ? { -readonly [K in keyof W]: Success<W[K]> }
    : never

  /**
   * The failures `W`'s planner and known reverts have: the union for a tuple, any ensforge error for a plan.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Error<W> = W extends Write<infer _A, infer E> ? E
    : W extends Plan.Plan ? EnsforgeError.EnsforgeError
    : W extends ReadonlyArray<infer Member> ? Error<Member>
    : never

  /**
   * The failures any send can have, whatever it sends.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type SendError =
    | ChainError.ChainError
    | WalletError.WalletError
    | PlanError.PlanError
    | ConfigError.ConfigError
    | GatewayError.GatewayError

  /**
   * A step's progress, reported to `onStep` as it happens: `waiting` before a step's chain-time wait,
   * `awaiting-signatures` once a Safe proposed it and until its owners execute it, `submitted` once sent, `confirmed`
   * once its receipts arrived, and `failed` with the error that stopped the send.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Event {
    readonly planId: string
    readonly step: Plan.Step
    readonly status: "waiting" | "awaiting-signatures" | "submitted" | "confirmed" | "failed"
    /** The step's transactions, once submitted; none for an off-chain step. */
    readonly hashes?: ReadonlyArray<Hex> | undefined
    /** The EIP-5792 bundle the step went in. */
    readonly bundleId?: string | undefined
    /** What the route (`via`) returned for the step, when one sent it. */
    readonly reference?: string | undefined
    /** The Safe transaction the Safe's owners sign, while the step awaits their signatures. */
    readonly safeTxHash?: Hex | undefined
    /** How many of the Safe's owners must sign, while the step awaits their signatures. */
    readonly threshold?: number | undefined
    readonly error?: EnsforgeError.EnsforgeError | undefined
  }

  /**
   * How steps reach the wallet. `"auto"` sends consecutive steps as one EIP-5792 bundle when the wallet sends atomic
   * bundles, and one transaction per call otherwise. `"batch"` always bundles, and fails without atomic support.
   * `"sequential"` never bundles.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Mode = "auto" | "batch" | "sequential"

  /**
   * An ERC-7677 paymaster service that pays for the bundles a send makes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Paymaster {
    readonly url: string
    readonly context?: Readonly<Record<string, unknown>> | undefined
  }

  /**
   * A route that sends a write for the signer, such as a smart account or a relayer, failing with `E`. Make one with
   * `Write.via`.
   *
   * **Details**
   *
   * A route is never applied implicitly: a write goes through one only when `via` is passed.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Via<out E = never> extends Pipeable.Pipeable, Inspectable.Inspectable {
    readonly [ViaTypeId]: { readonly _E: Types.Covariant<E> }
    /** Names the route in progress events and errors, such as `"hca"`. */
    readonly id: string
  }

  /**
   * Types of `Write.Via`.
   *
   * @stability stable
   * @since 1.3.0
   */
  export namespace Via {
    /**
     * What a route sees of the write it sends.
     *
     * @stability stable
     * @category models
     * @since 1.3.0
     */
    export interface Context {
      readonly chainId: number
      /** The signer of the write. */
      readonly account: Address | undefined
      readonly publicClient: Ensforge.ViemClient
      /** The wallet that signs, on whatever chain it is; `undefined` without one. */
      readonly walletClient: Ensforge.ViemClient | undefined
    }

    /**
     * Where a step a route sent is: pending, landed with its transactions, or failed. A failure without
     * transactions can be sent again; one with them reverted.
     *
     * @stability stable
     * @category models
     * @since 1.3.0
     */
    export type Status =
      | { readonly status: "pending" }
      | { readonly status: "success"; readonly hashes: ReadonlyArray<Hex> }
      | { readonly status: "failed"; readonly reason: string; readonly hashes?: ReadonlyArray<Hex> | undefined }

    /**
     * The failures of route `V`.
     *
     * @stability stable
     * @category type-level
     * @since 1.3.0
     */
    export type Error<V> = V extends Via<infer E> ? E : never
  }

  /**
   * What a sent write returns.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Result<A> {
    /**
     * The write's own value, such as a deployed resolver's address. Some writes read it from their receipts, such as
     * the names `Registration.register` registered.
     */
    readonly value: A
    readonly plan: Plan.Plan
    /** The last transaction's hash. */
    readonly hash: Hex
    /** Every transaction's hash, in order. */
    readonly hashes: ReadonlyArray<Hex>
    /** The receipts the send waited for; the last one's unless `confirmations` is `0`. */
    readonly receipts: ReadonlyArray<TransactionReceipt>
    /** The last EIP-5792 bundle's id, when steps went as bundles. */
    readonly bundleId?: string | undefined
  }
}

/**
 * Checks whether a value is a write.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isWrite: (u: unknown) => u is Write.Any = internal.isWrite

/**
 * A key that names a write by what it does: its operation and its options. Writes made with equal options have equal
 * keys, whatever their field order.
 *
 * **When to use**
 *
 * Use to cache or compare writes by value, such as a review screen that plans a write only when it changes.
 *
 * **Details**
 *
 * Options are written as canonical JSON: fields sorted, `undefined` fields and functions dropped, bigints as `123n`
 * and bytes as hex. Names and addresses are kept as given, so `Nick.eth` and `nick.eth` give two keys.
 *
 * **Example** (Equal writes, equal keys)
 *
 * ```ts import.meta.vitest
 * import { Records, Write } from "@ensforge/sdk"
 *
 * const a = Records.set({ name: "nick.eth", texts: { url: "https://nick.eth.limo" } })
 * const b = Records.set({ texts: { url: "https://nick.eth.limo" }, name: "nick.eth" })
 *
 * Write.key(a) === Write.key(b) // => true
 * Write.key(a) // => 'Records.set:{"name":"nick.eth","texts":{"url":"https://nick.eth.limo"}}'
 * ```
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const key: (write: Write.Any) => string = writeKey.keyOf

/**
 * Makes a write from contract calls, sent in order as one step: for calls ensforge has no function for.
 *
 * **Details**
 *
 * The write is sent on the client's ENS chain unless `chainId` says otherwise. It goes through the same pipeline as
 * every ensforge write: simulation, progress, receipts, and reverts decoded against every ENS contract error.
 *
 * **Example** (A custom call)
 *
 * ```ts import.meta.vitest
 * import { Write } from "@ensforge/sdk"
 *
 * const write = Write.fromCalls({
 *   operation: "Custom.ping",
 *   calls: [{ to: "0x0000000000000000000000000000000000000001", data: "0x" }]
 * })
 *
 * write.operation // => "Custom.ping"
 * Write.isWrite(write) // => true
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromCalls = (options: fromCalls.Options): Write<void, EnsforgeError.EnsforgeError> => {
  const operation = options.operation ?? "Write.fromCalls"
  const calls = options.calls.map(({ to, data, value }): Plan.Call => ({ to, data, value: value ?? BigInt(0) }))

  return internal.make({
    options,
    operation,
    plan: ({ ens, account }) =>
      Effect.succeed(makePlan({
        operation,
        chainId: options.chainId ?? ens.chain.id,
        account,
        steps: [{ id: "calls", description: options.description ?? operation, calls }]
      })),
    value: () => undefined
  })
}

/**
 * Types of `Write.fromCalls`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace fromCalls {
  /**
   * Options for `Write.fromCalls`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly calls: ReadonlyArray<{ readonly to: Address; readonly data: Hex; readonly value?: bigint | undefined }>
    /** The chain the calls are sent on; the client's ENS chain when unset. */
    readonly chainId?: number | undefined
    /** Names the write in its plan and errors. */
    readonly operation?: string | undefined
    /** The step's description, for a progress display. */
    readonly description?: string | undefined
  }
}

/**
 * Makes a custom route: a smart account, relayer or other executor that sends writes for the signer.
 *
 * **Details**
 *
 * - Routes are never applied implicitly. A write goes through one only when `via` is passed to `Write.send`,
 *   `Write.prepare`, `Write.simulate`, `Write.estimateGas` or `Write.resume`.
 * - `sender` returns the account the calls run as (`msg.sender`); planners that deploy or grant to the sender read it.
 * - `prepare` rewrites the plan. It must keep steps marked `from: "signer"`: those are sent by the signer's wallet,
 *   never by the route. The plan keeps its id.
 * - `send` sends one step and returns a reference; `status` reports where that reference is. A route without `send`
 *   only rewrites plans, and its steps go to the wallet.
 * - A rejection that is an ensforge error passes through. Anything else becomes `PlanError` `RouteFailed`, with the
 *   rejection as its `cause`.
 *
 * **Example** (A route that tags its plans)
 *
 * ```ts import.meta.vitest
 * import { Write } from "@ensforge/sdk"
 *
 * const route = Write.via({ id: "relayer", prepare: async (plan) => ({ ...plan, operation: `relayed:${plan.operation}` }) })
 *
 * route.id // => "relayer"
 * Write.isVia(route) // => true
 * ```
 *
 * @stability stable
 * @category routes
 * @since 1.3.0
 */
export const via = (options: via.Options): Write.Via<EnsforgeError.EnsforgeError> => route.fromPromise(options)

/**
 * Types of `Write.via`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace via {
  /**
   * The members of a route made with `Write.via`, each returning a Promise. Every member is optional.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly id: string
    readonly sender?: ((context: Write.Via.Context) => Promise<Address>) | undefined
    readonly prepare?: ((plan: Plan.Plan, context: Write.Via.Context) => Promise<Plan.Plan>) | undefined
    readonly send?: ((step: Plan.Step, context: Write.Via.Context) => Promise<string>) | undefined
    readonly status?: ((reference: string, context: Write.Via.Context) => Promise<Write.Via.Status>) | undefined
  }
}

/**
 * Checks whether a value is a route made with `Write.via`.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isVia: (u: unknown) => u is Write.Via<unknown> = route.isVia

/**
 * Plans, simulates and sends a write, writes merged into one plan, or a plan prepared before, then waits for the
 * receipts.
 *
 * **Details**
 *
 * - Steps are sent in order. With a wallet that sends atomic EIP-5792 bundles, consecutive steps go as one bundle
 *   of up to `maxBundleCalls` calls (`mode: "auto"`); otherwise one transaction per call, each after the previous
 *   one's receipt. A step that waits for chain time starts a new bundle.
 * - Writes in one array are planned together, as `Write.prepare` does.
 * - A plan on another chain than the wallet's asks the wallet to switch first.
 * - Progress is saved to `ens.config.storage` after every submission, so `Write.resume` continues a send that was
 *   interrupted.
 * - A failing simulation stops the send before the wallet prompt, with the revert explained: a plan prepared before
 *   its name changed fails with `PlanError` `PlanStale`.
 * - `onStep` is called synchronously with each step's progress.
 * - Aborting rejects at once, but cannot close a wallet prompt. When the user still approves it, its transaction or
 *   bundle is saved to the plan's progress, so `Write.resume` confirms it instead of sending it again.
 *   A step a `via` route was sending is not saved: check what landed before resuming it.
 * - From a Safe (a contract account with `getThreshold` and `VERSION`), the wallet answers with a `safeTxHash` the
 *   owners sign, not a transaction. The step is reported as `awaiting-signatures`, and the send follows the Safe's
 *   `ExecutionSuccess` and `ExecutionFailure` logs (Safe v1.3 and later) to the transaction that executed it, for up
 *   to `safeTimeout`. An execution that failed rejects with `ChainError` `SafeExecutionFailed`.
 * - Off-chain steps (ERC-7884) need a signer with a private key: gateways recover the EIP-712 signature with
 *   `ecrecover` and do not check ERC-1271 signatures. A plan with an off-chain step sent from a Safe or another
 *   contract account rejects with `WalletError` `OffchainSignerUnsupported` before anything is signed or sent.
 *
 * **Example** (Sending calls)
 *
 * ```ts
 * import { Ensforge, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const { hash } = await Write.send(ens, Write.fromCalls({ calls: [{ to, data }] }))
 * ```
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function send<const W extends Write.Any | Plan.Plan | readonly [Write.Any, ...ReadonlyArray<Write.Any>]>(
  ens: Ensforge.Ensforge,
  write: W,
  options?: send.Options
): Promise<Write.Result<Write.Success<W>>> {
  // The pipeline is untyped in the write's value; `Write.Success` names it.
  return run(pipeline.send(ens, write, options ?? {}), options) as Promise<Write.Result<Write.Success<W>>>
}

/**
 * Types of `Write.send`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace send {
  /**
   * Options for `Write.send`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends prepare.Options {
    /**
     * Simulate before the wallet prompt.
     *
     * @default the client's `simulate`
     */
    readonly simulate?: boolean | undefined
    /**
     * Confirmations to wait for on the last transaction. `0` resolves once every transaction is submitted, except for
     * a write whose value is read from its receipts, such as `Registration.register`'s token ids: it still waits for
     * each receipt.
     *
     * @default 1
     */
    readonly confirmations?: number | undefined
    /** How long to wait for each receipt or bundle, in milliseconds. */
    readonly timeout?: number | undefined
    /**
     * From a Safe, how long to wait for its owners to sign and execute each Safe transaction, in milliseconds. A send
     * that times out fails with `ReceiptTimeout`; `Write.resume` waits for the same Safe transaction again.
     *
     * @default 86_400_000 (a day)
     */
    readonly safeTimeout?: number | undefined
    /**
     * How steps reach the wallet.
     *
     * @default "auto"
     */
    readonly mode?: Write.Mode | undefined
    /**
     * The most calls one EIP-5792 bundle of several steps holds. The calls of one step are never split, so a step with
     * more goes as a larger bundle of its own: use `mode: "sequential"` for a wallet that refuses it.
     *
     * @default 10
     */
    readonly maxBundleCalls?: number | undefined
    /**
     * Pays for the bundles through an ERC-7677 paymaster. The wallet must report `paymasterService`. A wallet without
     * atomic bundles gets each step as a bundle of its own, and a step that must land as one batch fails with
     * `WalletBatchUnsupported` before the wallet is asked.
     */
    readonly paymaster?: Write.Paymaster | undefined
    readonly onStep?: ((event: Write.Event) => void) | undefined
  }

  /**
   * What `Write.send` rejects with for `W`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType<W> = Write.Error<W> | Write.SendError
}

/**
 * Plans a write, or writes merged in order, against current state, without sending it.
 *
 * **Details**
 *
 * - Each write of an array is planned as if the ones before it had landed: `Records.set` after a `Resolver.set` for the
 *   same name writes to the new resolver, and a subname goes in the registry an earlier write attaches.
 * - A write that has to read what an earlier one changes, such as records to copy or a resolver not deployed yet, fails
 *   with `PlanError` (`PlanStale`). Send the earlier one first.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function prepare<const W extends Write.Any | readonly [Write.Any, ...ReadonlyArray<Write.Any>]>(
  ens: Ensforge.Ensforge,
  write: W,
  options?: prepare.Options
): Promise<Plan.Plan> {
  return run(pipeline.prepare(ens, write, options ?? {}), options)
}

/**
 * Types of `Write.prepare`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace prepare {
  /**
   * Options for `Write.prepare`, `Write.simulate` and `Write.estimateGas`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Aborts the call: it rejects with `signal.reason` and stops its requests. */
    readonly signal?: AbortSignal | undefined
    /** The signer, when not the client's. */
    readonly account?: Account | Address | undefined
    /** The route that sends the write for the signer. Its `sender` and `prepare` shape the plan. */
    readonly via?: Write.Via<any> | undefined
  }
}

/**
 * Simulates every step of a write or a plan in order, without sending it.
 *
 * **Details**
 *
 * Steps after a wait are simulated in later blocks, timed after the wait, when the node supports it; otherwise only
 * the steps before the first wait. A node without `eth_simulateV1` runs each call alone, so the steps from the first call
 * that fails and may need an earlier one are left out. A failing step's error is explained as a send's would be.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function simulate(
  ens: Ensforge.Ensforge,
  write: Write.Any | Plan.Plan | readonly [Write.Any, ...ReadonlyArray<Write.Any>],
  options?: prepare.Options
): Promise<Plan.Simulation> {
  return run(pipeline.simulate(ens, write, options ?? {}), options)
}

/**
 * The gas and value sending a write or a plan takes, with the headroom ensforge sends each call with.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function estimateGas(
  ens: Ensforge.Ensforge,
  write: Write.Any | Plan.Plan | readonly [Write.Any, ...ReadonlyArray<Write.Any>],
  options?: prepare.Options
): Promise<Plan.Estimate> {
  return run(pipeline.estimateGas(ens, write, options ?? {}), options)
}

/**
 * Continues a send that was interrupted, from its saved progress or its plan id: confirms the steps it submitted and
 * sends the rest.
 *
 * **Details**
 *
 * - A transaction the wallet sped up while ensforge waited for it is saved under its replacement's hash, so resuming
 *   confirms the step instead of sending it again.
 * - A Safe transaction the owners had not executed yet is saved with its `safeTxHash`, so resuming waits for its
 *   execution instead of proposing it again.
 * - Given a `Plan.Progress`, the storage's progress of the same plan is used when it is newer.
 *
 * **Gotchas**
 *
 * - A transaction sped up while no send was waiting for it is unknown under its saved hash, and its step is sent
 *   again: record the replacement with `Write.reconcile` first.
 * - Nothing locks a plan: resuming it while another send or resume of it still runs, such as in another tab, can send a
 *   step twice.
 * - A plan a route sent resumes only with the same route: without `via` it fails with `PlanError`
 *   `PlanRouteRequired`.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function resume(
  ens: Ensforge.Ensforge,
  target: { readonly id: string } | Plan.Progress,
  options?: Omit<send.Options, "account">
): Promise<Write.Result<void>> {
  return run(pipeline.resume(ens, target, options ?? {}), options)
}

/**
 * The saved progress of a plan sent before.
 *
 * **Gotchas**
 *
 * - Rejects with `PlanError` `PlanNotFound` when the client's storage has no plan with the id, or the storage fails.
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export function getProgress(ens: Ensforge.Ensforge, options: getProgress.Options): Promise<Plan.Progress> {
  return run(progress.getProgress(ens, options.id, "Write.getProgress"), options)
}

/**
 * Types of `Write.getProgress`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getProgress {
  /**
   * Options for `Write.getProgress`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Aborts the call: it rejects with `signal.reason` and stops its requests. */
    readonly signal?: AbortSignal | undefined
    readonly id: string
  }
}

/**
 * The saved progress of every plan in the client's storage, most recently changed first.
 *
 * **Gotchas**
 *
 * - Rejects with `PlanError` `PlanNotFound` (`id` `""`) when the client's storage fails.
 *
 * **Example** (Plans left pending)
 *
 * ```ts
 * import { Write } from "@ensforge/sdk"
 *
 * const pending = await Write.listProgress(ens, { account, status: "pending" })
 * for (const progress of pending) await Write.resume(ens, progress)
 * ```
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export function listProgress(
  ens: Ensforge.Ensforge,
  options?: listProgress.Options
): Promise<ReadonlyArray<Plan.Progress>> {
  return run(progress.listProgress(ens, options ?? {}), options)
}

/**
 * Types of `Write.listProgress`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace listProgress {
  /**
   * Options for `Write.listProgress`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Aborts the call: it rejects with `signal.reason` and stops its requests. */
    readonly signal?: AbortSignal | undefined
    /** Only plans prepared for this account. */
    readonly account?: Address | undefined
    readonly status?: Plan.Progress["status"] | undefined
  }
}

/**
 * Records a transaction sent outside ensforge for a step, such as when a wallet lost the response, so `Write.resume`
 * confirms it instead of sending the step again.
 *
 * **Details**
 *
 * For a step of several calls, the hash joins those already saved: it replaces the first one the chain no longer knows,
 * such as a transaction that was sped up, and otherwise stands for the next call. A batch transaction stands for every
 * call of the step it carries.
 *
 * **Gotchas**
 *
 * - Rejects with `InputError` `InvalidArgument` for a hash that is not 32 bytes, a step the plan does not have, or a
 *   transaction that is neither from the plan's account nor to one of the step's contracts.
 * - Rejects with `PlanError` `PlanNotFound` when the client's storage has no plan with the id, or the storage fails.
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export function reconcile(ens: Ensforge.Ensforge, options: reconcile.Options): Promise<Plan.Progress> {
  return run(progress.reconcile(ens, options), options)
}

/**
 * Types of `Write.reconcile`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace reconcile {
  /**
   * Options for `Write.reconcile`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Aborts the call: it rejects with `signal.reason` and stops its requests. */
    readonly signal?: AbortSignal | undefined
    readonly id: string
    readonly step: string
    readonly hash: Hex
  }

  /**
   * What `Write.reconcile` rejects with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | PlanError.PlanError
    | InputError.InputError
    | ChainError.ChainError
    | ConfigError.ConfigError
}
