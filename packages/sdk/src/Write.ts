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
import { make as makePlan } from "./internal/plan/plan.ts"
import { run } from "./internal/run.ts"
import * as pipeline from "./internal/write/pipeline.ts"
import * as internal from "./internal/write/write.ts"
import type * as Plan from "./Plan.ts"
import type * as PlanError from "./PlanError.ts"
import type * as WalletError from "./WalletError.ts"

const TypeId = "~@ensforge/sdk/Write" as const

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
  /** The public function that made it, such as `"Record.set"`. */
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
   * A step's progress, reported to `onStep` as it happens.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Event {
    readonly planId: string
    readonly step: Plan.Step
    readonly status: "waiting" | "submitted" | "confirmed" | "failed"
    /** The step's transactions, once submitted. */
    readonly hashes?: ReadonlyArray<Hex> | undefined
    readonly error?: EnsforgeError.EnsforgeError | undefined
  }

  /**
   * What a sent write returns.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Result<A> {
    /** The write's own value, such as a deployed resolver's address. */
    readonly value: A
    readonly plan: Plan.Plan
    /** The last transaction's hash. */
    readonly hash: Hex
    /** Every transaction's hash, in order. */
    readonly hashes: ReadonlyArray<Hex>
    /** The receipts the send waited for; the last one's unless `confirmations` is `0`. */
    readonly receipts: ReadonlyArray<TransactionReceipt>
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
 * Plans, simulates and sends a write, writes merged into one plan, or a plan prepared before, then waits for the
 * receipts.
 *
 * **Details**
 *
 * - Steps are sent in order, one transaction per call, each after the previous one's receipt.
 * - Progress is saved to `ens.config.storage` after every submission, so `Write.resume` continues a send that was
 *   interrupted.
 * - A failing simulation stops the send before the wallet prompt, with the decoded revert.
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
  export interface Options {
    /** The signer, when not the client's. */
    readonly account?: Account | Address | undefined
    /**
     * Simulate before the wallet prompt.
     *
     * @default the client's `simulate`
     */
    readonly simulate?: boolean | undefined
    /**
     * Confirmations to wait for on the last transaction. `0` resolves once every transaction is submitted.
     *
     * @default 1
     */
    readonly confirmations?: number | undefined
    /** How long to wait for each receipt, in milliseconds. */
    readonly timeout?: number | undefined
    readonly onStep?: ((event: Write.Event) => void) | undefined
    readonly signal?: AbortSignal | undefined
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
    /** The account to plan for, when not the client's. */
    readonly account?: Account | Address | undefined
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Simulates every step of a write or a plan in order, without sending it.
 *
 * **Details**
 *
 * Steps after a wait are simulated in later blocks, timed after the wait, when the node supports it; otherwise only
 * the steps before the first wait.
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
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export function resume(
  ens: Ensforge.Ensforge,
  target: { readonly id: string } | Plan.Progress,
  options?: send.Options
): Promise<Write.Result<void>> {
  return run(pipeline.resume(ens, target, options ?? {}), options)
}
