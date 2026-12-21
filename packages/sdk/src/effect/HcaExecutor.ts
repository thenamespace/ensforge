/**
 * HCA executors: how `Hca.route` runs the executions of an HCA, with custom executors' members as Effects that read
 * the `Ensforge` service.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import * as Root from "../HcaExecutor.ts"
import * as internal from "../internal/hca/executors/make.ts"
import type * as Plan from "../Plan.ts"
import type * as Write from "../Write.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * Runs the executions of an HCA for `Hca.route`; see `HcaExecutor.HcaExecutor` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type HcaExecutor<E = never> = Root.HcaExecutor<E>

/**
 * Types of `HcaExecutor.HcaExecutor`; see the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace HcaExecutor {
  /**
   * What an executor can do; see `HcaExecutor.HcaExecutor.Capabilities` in the Promise API.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Capabilities = Root.HcaExecutor.Capabilities
  /**
   * One execution the route asks an executor to run; see `HcaExecutor.HcaExecutor.Request` in the Promise API.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Request = Root.HcaExecutor.Request
  /**
   * The gas refund an executor quotes; see `HcaExecutor.HcaExecutor.QuotedRefund` in the Promise API.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type QuotedRefund = Root.HcaExecutor.QuotedRefund
  /**
   * The failures of executor `X`.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Error<X> = Root.HcaExecutor.Error<X>
}

/**
 * The parts of a Rhinestone SDK instance `HcaExecutor.rhinestone` uses; see `HcaExecutor.RhinestoneSdk` in the
 * Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RhinestoneSdk = Root.RhinestoneSdk

/**
 * A Rhinestone SDK account, as `RhinestoneSdk.createAccount` returns it; see `HcaExecutor.RhinestoneAccount` in the
 * Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RhinestoneAccount = Root.RhinestoneAccount

/**
 * Checks whether a value is an HCA executor.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isHcaExecutor: (u: unknown) => u is Root.HcaExecutor<unknown> = Root.isHcaExecutor

/**
 * The owner's wallet sends each execution; see `HcaExecutor.owner` in the Promise API.
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const owner: () => Root.HcaExecutor<never> = Root.owner

/**
 * Owner-signed ERC-4337 UserOperations through a bundler; see `HcaExecutor.bundler` in the Promise API.
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const bundler: (options: Root.bundler.Options) => Root.HcaExecutor<never> = Root.bundler

/**
 * Pimlico's hosted bundler and paymaster; see `HcaExecutor.pimlico` in the Promise API.
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const pimlico: (options: Root.pimlico.Options) => Root.HcaExecutor<never> = Root.pimlico

/**
 * Rhinestone intents through the app's Rhinestone SDK; see `HcaExecutor.rhinestone` in the Promise API.
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const rhinestone: (options: Root.rhinestone.Options) => Root.HcaExecutor<never> = Root.rhinestone

/**
 * The members of an executor made with the Effect `HcaExecutor.make`, each an Effect that may read `Ensforge`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface MakeOptions<E> {
  readonly id: string
  readonly capabilities: Root.HcaExecutor.Capabilities
  readonly send?:
    | ((request: Root.HcaExecutor.Request, context: Write.Write.Via.Context) => Effect.Effect<string, E, Ensforge>)
    | undefined
  readonly status?:
    | ((reference: string, context: Write.Write.Via.Context) => Effect.Effect<Write.Write.Via.Status, E, Ensforge>)
    | undefined
  readonly quote?:
    | ((
      request: Root.HcaExecutor.Request,
      context: Write.Write.Via.Context
    ) => Effect.Effect<ReadonlyArray<Plan.Fee>, E, Ensforge>)
    | undefined
  readonly quoteRefund?:
    | ((
      request: Root.HcaExecutor.Request,
      context: Write.Write.Via.Context
    ) => Effect.Effect<Root.HcaExecutor.QuotedRefund | undefined, E, Ensforge>)
    | undefined
}

/**
 * Makes an executor whose members are Effects; see `HcaExecutor.make` in the Promise API for the rules executors
 * follow. Routing through it adds its error type, `E`, to `Hca.route`'s and so to the send's errors.
 *
 * **Example** (A relayer with its own error)
 *
 * ```ts import.meta.vitest
 * import { HcaExecutor } from "@ensforge/sdk/effect"
 * import * as Data from "effect/Data"
 * import * as Effect from "effect/Effect"
 *
 * class RelayerDown extends Data.TaggedError("RelayerDown") {}
 *
 * const relayer = HcaExecutor.make({
 *   id: "relayer",
 *   capabilities: { sessions: false, sponsorship: true, deploys: false },
 *   send: () => Effect.fail(new RelayerDown())
 * })
 *
 * relayer.id // => "relayer"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make = <E = never>(options: MakeOptions<E>): Root.HcaExecutor<E> => {
  const { capabilities, id, quote, quoteRefund, send, status } = options

  return internal.make<E>({
    id,
    capabilities,
    send: send && ((request, context, ens) => Effect.provideService(send(request, context), Ensforge, ens)),
    status: status && ((reference, context, ens) => Effect.provideService(status(reference, context), Ensforge, ens)),
    quote: quote && ((request, context, ens) => Effect.provideService(quote(request, context), Ensforge, ens)),
    quoteRefund: quoteRefund &&
      ((request, context, ens) => Effect.provideService(quoteRefund(request, context), Ensforge, ens))
  })
}
