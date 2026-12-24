/**
 * Hooks that send writes and track them, and plan writes for review.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as Plan from "@ensforge/sdk/Plan"
import * as Write from "@ensforge/sdk/Write"
import * as Arr from "effect/Array"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import { writeSender } from "./internal/writeAtom.ts"
import { writeSubjects } from "./internal/writeSubjects.ts"
import * as Read from "./Read.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Options a send passes on to `Write.send`, such as `via`, `account` or `onStep`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SendOptions = Omit<Write.send.Options, "signal">

/**
 * Configures a write hook.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface WriteConfig {
  /** The client to send with instead of the provider's. */
  readonly client?: Ensforge.Ensforge | undefined
}

/**
 * What a write hook returns: functions that send, and the state of the latest send.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface WriteResult<Input, A, E> {
  /** Sends; the outcome lands in `status`, `data` and `error`. Stable across renders. */
  readonly send: (input: Input, options?: SendOptions | undefined) => void
  /** Sends and settles with this send's own outcome, even when later sends start. Stable across renders. */
  readonly sendAsync: (input: Input, options?: SendOptions | undefined) => Promise<A>
  /** The latest send's value, once it succeeded. */
  readonly data: A | undefined
  /** What the latest send failed with. */
  readonly error: E | undefined
  /** The status of the latest send started. */
  readonly status: "idle" | "pending" | "success" | "error"
  readonly isPending: boolean
  /** The latest send's progress, one event per step change: `waiting`, `submitted`, `confirmed`, `failed`. */
  readonly steps: ReadonlyArray<Write.Write.Event>
  /** Clears the state and the steps. Sends in flight are not interrupted. Stable across renders. */
  readonly reset: () => void
}

/**
 * Sends any write, or writes merged into one plan, and tracks the latest send.
 *
 * **When to use**
 *
 * Use to send any write. Named hooks such as `useSetRecords` are presets of this one that build the write from
 * options.
 *
 * **Details**
 *
 * - Each component has its own state.
 * - The state follows the latest send started; each `sendAsync` settles with its own send.
 * - `steps` lists the plan's progress as it happens, for writes of several steps (approve, commit, register).
 * - Once a send succeeds, reads of the names and addresses its plan touched refresh: chain reads at once, indexer
 *   reads once the indexer reports the write's block. A send that fails after one of its steps was confirmed
 *   refreshes them too.
 *
 * **Gotchas**
 *
 * - `reset` never interrupts a send: a sent transaction cannot be taken back. The send's `sendAsync` promise still
 *   settles, but it no longer updates the state.
 *
 * **Example** (Saving records with progress)
 *
 * ```ts
 * import { useWrite } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk"
 * import { createElement } from "react"
 *
 * const Save = (props: { readonly name: string }) => {
 *   const { send, isPending, steps } = useWrite()
 *   const write = Records.set({ name: props.name, texts: { url: "https://alice.xyz" } })
 *
 *   return createElement(
 *     "button",
 *     { disabled: isPending, onClick: () => send(write) },
 *     isPending ? `${steps.length} step event(s)` : "Save"
 *   )
 * }
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useWrite = (
  config?: WriteConfig | undefined
): WriteResult<
  Write.Write.Any | ReadonlyArray<Write.Write.Any>,
  Write.Write.Result<unknown>,
  EnsforgeError.EnsforgeError
> => useWriteAtom(config?.client, writeSender)

const prepare = Read.make({
  key: "Write.prepare",
  // `input` is a getter, so the cache key is the writes' `Write.key`s and never the write values.
  run: (options: {
    readonly writes: ReadonlyArray<string>
    /** What the writes are about, so a change to it plans them again, after a failure too. */
    readonly names: ReadonlyArray<string>
    readonly addresses: ReadonlyArray<string>
    readonly input: () => Write.Write.Any | ReadonlyArray<Write.Write.Any>
  }) => {
    const input = options.input()

    // `Write.prepare` takes a non-empty tuple; an empty list fails its planning with `PlanInvalid`.
    return EffectWrite.prepare(input as Write.Write.Any | readonly [Write.Write.Any, ...Array<Write.Write.Any>])
  }
})

/**
 * Plans a write, or writes merged into one plan, without sending it: its steps, calls and warnings, for a review
 * screen before the wallet prompt.
 *
 * **When to use**
 *
 * Use to show what a write will do and to disable a submit button while it cannot be planned, such as when the
 * account lacks permission.
 *
 * **Details**
 *
 * - A read: cached by the writes' `Write.key`, so an equal write made again on each render is planned once.
 * - `undefined` plans nothing.
 * - Writes that touch a name or account of these writes, or a name's parent, plan them again, whether planning succeeded
 *   or failed: creating a subname plans the records waiting for it.
 *
 * **Example** (Reviewing a records update)
 *
 * ```ts
 * import { usePrepare } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk"
 *
 * const { data: plan, error } = usePrepare(Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } }))
 * plan?.steps.length
 * ```
 *
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePrepare = (
  write: Write.Write.Any | ReadonlyArray<Write.Write.Any> | undefined,
  config?: ReadConfig | undefined
): ReadResult<Plan.Plan, EnsforgeError.EnsforgeError> => {
  const writes = write === undefined ? [] : Write.isWrite(write) ? [write] : write

  return useRead(
    prepare,
    write === undefined
      ? undefined
      : { writes: Arr.map(writes, Write.key), ...writeSubjects(writes), input: () => write },
    config
  )
}
