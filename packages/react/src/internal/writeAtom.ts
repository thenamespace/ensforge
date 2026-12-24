import * as EnsforgeService from "@ensforge/sdk/effect/Ensforge"
import * as EffectWrite from "@ensforge/sdk/effect/Write"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as Write from "@ensforge/sdk/Write"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as Result from "effect/Result"

import type { SendOptions } from "../WriteHooks.ts"
import { refreshAfterWrite } from "./refresh.ts"
import { runPromise } from "./run.ts"

/**
 * What a write sends: any `Write`, or writes merged into one plan.
 *
 * @internal
 */
export type WriteInput = Write.Write.Any | ReadonlyArray<Write.Write.Any>

/**
 * A write as atoms: `result` holds the latest send's outcome and sends when set, `steps` the latest send's progress,
 * and `send` sends and ends with its own outcome.
 *
 * @internal
 */
export interface WriteAtom<Input, A, E> {
  /** The latest send's outcome. Setting an input sends it; `Atom.Reset` clears the outcome and the steps. */
  readonly result: Atom.Writable<AsyncResult.AsyncResult<A, E>, Input | Atom.Reset>
  readonly steps: Atom.Atom<ReadonlyArray<Write.Write.Event>>
  /**
   * Sends and ends with this send's own outcome, even when later sends start while it runs. `client` sends instead of
   * the atoms' own.
   */
  readonly send: (
    input: Input,
    options?: SendOptions | undefined,
    client?: Ensforge.Ensforge | undefined
  ) => Effect.Effect<A, E, AtomRegistry.AtomRegistry>
}

/**
 * How a write atom sends one input: an Effect of the sdk, which reports its progress to `onStep`. `sent` gives the
 * `Write.Result` of a value whose plan changed reads, and `undefined` for one that changed none, such as a signature.
 *
 * @internal
 */
export interface Sender<Input, A, E> {
  readonly run: (input: Input, options: SendOptions) => Effect.Effect<A, E, EnsforgeService.Ensforge>
  readonly sent: (value: A) => Write.Write.Result<unknown> | undefined
}

interface Latest<A, E> {
  // The latest send's identity; sends started before it leave `result` and `steps` alone.
  readonly send: object | undefined
  readonly result: AsyncResult.AsyncResult<A, E>
}

const registryAtom = Atom.readable((get) => get.registry)

/**
 * Write atoms over `sender`. Each call makes new atoms, so each form has its own state.
 *
 * **Details**
 *
 * - One Effect per send: sends never interrupt each other, and `Atom.Reset` interrupts none, since a sent transaction
 *   cannot be taken back. `result` and `steps` follow the latest send started.
 * - Once a send succeeds, or fails after one of its steps was confirmed, the reads its plan changed refresh in the
 *   background (`refreshAfterWrite`); the send never waits for it.
 * - A send outlives its registry, which a provider disposes once unmounted: it goes on, and shows nothing.
 *
 * @internal
 */
export const make = <Input, A, E>(own: Ensforge.Ensforge, sender: Sender<Input, A, E>): WriteAtom<Input, A, E> => {
  const latest = Atom.make<Latest<A, E>>({ send: undefined, result: AsyncResult.initial() })
  const steps = Atom.make<ReadonlyArray<Write.Write.Event>>([])

  const send = Effect.fnUntraced(function*(
    input: Input,
    options?: SendOptions | undefined,
    client: Ensforge.Ensforge = own
  ) {
    const registry = yield* AtomRegistry.AtomRegistry
    const self = {}
    // A disposed registry throws on every use, and none of it may fail the send.
    const isLatest = () => Result.getOrElse(Result.try(() => registry.get(latest).send === self), () => false)
    let confirmed: string | undefined

    Result.try(() => {
      registry.set(latest, { send: self, result: AsyncResult.initial(true) })
      registry.set(steps, [])
    })
    const onStep = (event: Write.Write.Event) => {
      options?.onStep?.(event)
      if (event.status === "confirmed") confirmed = event.planId
      if (isLatest()) registry.set(steps, [...registry.get(steps), event])
    }

    const exit = yield* Effect.exit(
      Effect.provideService(sender.run(input, { ...options, onStep }), EnsforgeService.Ensforge, client)
    )
    if (isLatest()) registry.set(latest, { send: self, result: AsyncResult.fromExit(exit) })

    const sent = Exit.isSuccess(exit) ? sender.sent(exit.value) : undefined
    if (sent !== undefined) yield* Effect.forkDetach(refreshAfterWrite(registry, client, sent.plan, sent.receipts))
    if (Exit.isFailure(exit) && confirmed !== undefined) {
      // A failed send carries no plan; its saved progress does.
      yield* Effect.forkDetach(
        EffectWrite.getProgress({ id: confirmed }).pipe(
          Effect.flatMap((progress) => refreshAfterWrite(registry, client, progress.plan, [])),
          Effect.ignore,
          Effect.provideService(EnsforgeService.Ensforge, client)
        )
      )
    }

    return yield* exit
  })

  const result = Atom.writable(
    (get) => get(latest).result,
    (context, input: Input | Atom.Reset) => {
      if (input === Atom.Reset) {
        context.set(latest, { send: undefined, result: AsyncResult.initial() })
        context.set(steps, [])
        return
      }

      // The outcome lands in `result`; `send` is for callers that await it.
      runPromise(Effect.provideService(send(input), AtomRegistry.AtomRegistry, context.get(registryAtom))).catch(
        () => undefined
      )
    }
  )

  return { result, steps, send }
}

/**
 * Sends `Write` values with `Write.send`, resolving with its `Write.Result`.
 *
 * @internal
 */
export const writeSender: Sender<WriteInput, Write.Write.Result<unknown>, EnsforgeError.EnsforgeError> = {
  // `Write.send` takes a non-empty tuple; an empty list fails its planning with `PlanInvalid`.
  run: (input, options) =>
    EffectWrite.send(input as Write.Write.Any | readonly [Write.Write.Any, ...Array<Write.Write.Any>], options),
  sent: (result) => result
}

/**
 * Write atoms that send `Write` values with `client`.
 *
 * @internal
 */
export const writeAtom = (
  client: Ensforge.Ensforge
): WriteAtom<WriteInput, Write.Write.Result<unknown>, EnsforgeError.EnsforgeError> => make(client, writeSender)
