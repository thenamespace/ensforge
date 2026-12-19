/**
 * Writes: what ensforge sends, as values you prepare, simulate, estimate and send, with the client read from the
 * `Ensforge` service and failures in the error channel.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as pipeline from "../internal/write/pipeline.ts"
import type * as Plan from "../Plan.ts"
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
 * Makes a write from contract calls, sent in order as one step; see `Write.fromCalls` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const fromCalls: (options: Root.fromCalls.Options) => Root.Write<void, EnsforgeError.EnsforgeError> =
  Root.fromCalls

/**
 * Plans, simulates and sends a write, writes merged into one plan, or a plan; see `Write.send` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const send = <
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>]
>(
  write: W,
  options?: Omit<Root.send.Options, "signal">
): Effect.Effect<Root.Write.Result<Root.Write.Success<W>>, Root.send.ErrorType<W>, Ensforge> =>
  // The pipeline is untyped in the write's value and errors; `Write.Success` and `Write.Error` name them.
  Effect.flatMap(Ensforge, (ens) => pipeline.send(ens, write, options ?? {})) as Effect.Effect<
    Root.Write.Result<Root.Write.Success<W>>,
    Root.send.ErrorType<W>,
    Ensforge
  >

/**
 * Plans a write, or writes merged in order, without sending it; see `Write.prepare` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const prepare = <const W extends Root.Write.Any | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>]>(
  write: W,
  options?: Omit<Root.prepare.Options, "signal">
): Effect.Effect<Plan.Plan, Root.Write.Error<W> | Root.Write.SendError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.prepare(ens, write, options ?? {})) as Effect.Effect<
    Plan.Plan,
    Root.Write.Error<W> | Root.Write.SendError,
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
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>]
>(
  write: W,
  options?: Omit<Root.prepare.Options, "signal">
): Effect.Effect<Plan.Simulation, Root.Write.Error<W> | Root.Write.SendError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.simulate(ens, write, options ?? {})) as Effect.Effect<
    Plan.Simulation,
    Root.Write.Error<W> | Root.Write.SendError,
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
  const W extends Root.Write.Any | Plan.Plan | readonly [Root.Write.Any, ...ReadonlyArray<Root.Write.Any>]
>(
  write: W,
  options?: Omit<Root.prepare.Options, "signal">
): Effect.Effect<Plan.Estimate, Root.Write.Error<W> | Root.Write.SendError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.estimateGas(ens, write, options ?? {})) as Effect.Effect<
    Plan.Estimate,
    Root.Write.Error<W> | Root.Write.SendError,
    Ensforge
  >

/**
 * Continues a send that was interrupted; see `Write.resume` in the Promise API.
 *
 * @stability stable
 * @category sending
 * @since 1.3.0
 */
export const resume = (
  target: { readonly id: string } | Plan.Progress,
  options?: Omit<Root.send.Options, "signal">
): Effect.Effect<Root.Write.Result<void>, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => pipeline.resume(ens, target, options ?? {}))
