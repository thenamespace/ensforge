/**
 * Writes: what ensforge sends, as values you prepare, simulate, estimate and send, with the client read from the
 * `Ensforge` service and failures in the error channel.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as pipeline from "../internal/write/pipeline.ts"
import * as progress from "../internal/write/progress.ts"
import * as route from "../internal/write/route.ts"
import type * as Plan from "../Plan.ts"
import type * as PlanError from "../PlanError.ts"
import * as Root from "../Write.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A write ensforge can send; see `Write.Write` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Write<A = void, E = never> = Root.Write<A, E>

/**
 * Checks whether a value is a write.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isWrite: (u: unknown) => u is Root.Write.Any = Root.isWrite

/**
 * A key that names a write by its operation and options; see `Write.key` in the Promise API.
 *
 * @stability stable
 * @category getters
 * @since 1.3.0
 */
export const key: (write: Root.Write.Any) => string = Root.key

/**
 * Makes a write from contract calls, sent in order as one step; see `Write.fromCalls` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromCalls: (options: Root.fromCalls.Options) => Root.Write<void, EnsforgeError.EnsforgeError> =
  Root.fromCalls

/**
 * The members of a route made with the Effect `Write.via`: Effects that fail with `E` and read the client from the
 * `Ensforge` service.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ViaOptions<E> {
  readonly id: string
  readonly sender?: ((context: Root.Write.Via.Context) => Effect.Effect<Address, E, Ensforge>) | undefined
  readonly prepare?:
    | ((plan: Plan.Plan, context: Root.Write.Via.Context) => Effect.Effect<Plan.Plan, E, Ensforge>)
    | undefined
  readonly send?: ((step: Plan.Step, context: Root.Write.Via.Context) => Effect.Effect<string, E, Ensforge>) | undefined
  readonly status?:
    | ((reference: string, context: Root.Write.Via.Context) => Effect.Effect<Root.Write.Via.Status, E, Ensforge>)
    | undefined
}

/**
 * Makes a custom route whose members are Effects; see `Write.via` in the Promise API for the rules routes follow.
 * Passing it as `via` adds its error type, `E`, to the send's errors: they pass through as they are, and none becomes
 * `PlanError` (`RouteFailed`).
 *
 * **Example** (A route that tags its plans)
 *
 * ```ts import.meta.vitest
 * import { Write } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const route = Write.via({ id: "relayer", prepare: (plan) => Effect.succeed({ ...plan, operation: "relayed" }) })
 *
 * route.id // => "relayer"
 * ```
 *
 * @stability stable
 * @category routes
 * @since 1.3.0
 */
export const via = <E = never>(options: ViaOptions<E>): Root.Write.Via<E> => {
  const { id, prepare, send, sender, status } = options

  return route.make<E>({
    id,
    sender: sender && ((context, ens) => Effect.provideService(sender(context), Ensforge, ens)),
    prepare: prepare && ((plan, context, ens) => Effect.provideService(prepare(plan, context), Ensforge, ens)),
    send: send && ((step, context, ens) => Effect.provideService(send(step, context), Ensforge, ens)),
    status: status && ((reference, context, ens) => Effect.provideService(status(reference, context), Ensforge, ens))
  })
}

/**
 * Checks whether a value is a route made with `Write.via`.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isVia: (u: unknown) => u is Root.Write.Via<unknown> = Root.isVia

/**
 * Options of the Effect `Write.prepare`, `Write.simulate` and `Write.estimateGas`, with route `V`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type PrepareOptions<V> = Omit<Root.prepare.Options, "signal" | "via"> & { readonly via?: V | undefined }

/**
 * Options of the Effect `Write.send`, with route `V`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SendOptions<V> = Omit<Root.send.Options, "signal" | "via"> & { readonly via?: V | undefined }

/**
 * Plans, simulates and sends a write, writes merged into one plan, or a plan; see `Write.send` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const send = <
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>],
  V extends Root.Write.Via<any> = never
>(
  write: W,
  options?: SendOptions<V>
): Effect.Effect<
  Root.Write.Result<Root.Write.Success<W>>,
  Root.send.ErrorType<W> | Root.Write.Via.Error<V>,
  Ensforge
> =>
  // The pipeline is untyped in the write's value and errors; `Write.Success` and `Write.Error` name them.
  Effect.flatMap(Ensforge, (ens) => pipeline.send(ens, write, options ?? {})) as Effect.Effect<
    Root.Write.Result<Root.Write.Success<W>>,
    Root.send.ErrorType<W> | Root.Write.Via.Error<V>,
    Ensforge
  >

/**
 * Plans a write, or writes merged in order, without sending it; see `Write.prepare` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const prepare = <
  const W extends Root.Write.Any | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>],
  V extends Root.Write.Via<any> = never
>(
  write: W,
  options?: PrepareOptions<V>
): Effect.Effect<Plan.Plan, Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.prepare(ens, write, options ?? {})) as Effect.Effect<
    Plan.Plan,
    Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>,
    Ensforge
  >

/**
 * Simulates every step of a write or a plan in order; see `Write.simulate` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const simulate = <
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>],
  V extends Root.Write.Via<any> = never
>(
  write: W,
  options?: PrepareOptions<V>
): Effect.Effect<Plan.Simulation, Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.simulate(ens, write, options ?? {})) as Effect.Effect<
    Plan.Simulation,
    Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>,
    Ensforge
  >

/**
 * The gas and value sending a write or a plan takes; see `Write.estimateGas` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const estimateGas = <
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>],
  V extends Root.Write.Via<any> = never
>(
  write: W,
  options?: PrepareOptions<V>
): Effect.Effect<Plan.Estimate, Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.estimateGas(ens, write, options ?? {})) as Effect.Effect<
    Plan.Estimate,
    Root.Write.Error<W> | Root.Write.SendError | Root.Write.Via.Error<V>,
    Ensforge
  >

/**
 * Continues a send that was interrupted; see `Write.resume` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const resume = <V extends Root.Write.Via<any> = never>(
  target: { readonly id: string } | Plan.Progress,
  options?: Omit<SendOptions<V>, "account">
): Effect.Effect<Root.Write.Result<void>, EnsforgeError.EnsforgeError | Root.Write.Via.Error<V>, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.resume(ens, target, options ?? {}))

/**
 * The saved progress of a plan sent before; see `Write.getProgress` in the Promise API.
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export const getProgress = (
  options: Omit<Root.getProgress.Options, "signal">
): Effect.Effect<Plan.Progress, PlanError.PlanError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => progress.getProgress(ens, options.id, "Write.getProgress"))

/**
 * The saved progress of every plan in the client's storage; see `Write.listProgress` in the Promise API.
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export const listProgress = (
  options?: Omit<Root.listProgress.Options, "signal">
): Effect.Effect<ReadonlyArray<Plan.Progress>, PlanError.PlanError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => progress.listProgress(ens, options ?? {}))

/**
 * Records a transaction sent outside ensforge for a step; see `Write.reconcile` in the Promise API.
 *
 * @stability stable
 * @category progress
 * @since 1.3.0
 */
export const reconcile = (
  options: Omit<Root.reconcile.Options, "signal">
): Effect.Effect<Plan.Progress, Root.reconcile.ErrorType, Ensforge> =>
  // `reconcile` fails only with the reasons its Promise twin documents.
  Effect.flatMap(Ensforge, (ens) => progress.reconcile(ens, options)) as Effect.Effect<
    Plan.Progress,
    Root.reconcile.ErrorType,
    Ensforge
  >
