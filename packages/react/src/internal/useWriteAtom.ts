import { useAtomValue } from "@effect/atom-react/Hooks"
import { RegistryContext } from "@effect/atom-react/RegistryContext"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as React from "react"

import type * as WriteHooks from "../WriteHooks.ts"
import { useClient } from "./context.ts"
import { runPromise } from "./run.ts"
import * as WriteAtom from "./writeAtom.ts"

/**
 * The state of one component's write atoms over `sender`, which must be a module-level constant: later ones are
 * ignored. The atoms outlive a change of client, so a send in flight stays shown; each send uses the client given now.
 *
 * @internal
 */
export const useWriteAtom = <Input, A, E>(
  client: Ensforge.Ensforge | undefined,
  sender: WriteAtom.Sender<Input, A, E>
): WriteHooks.WriteResult<Input, A, E> => {
  const chosen = useClient(client)
  const registry = React.useContext(RegistryContext)
  const [atoms] = React.useState(() => WriteAtom.make(chosen, sender))
  const result = useAtomValue(atoms.result)
  const steps = useAtomValue(atoms.steps)

  const sendAsync = React.useCallback(
    (input: Input, options?: WriteHooks.SendOptions | undefined) =>
      runPromise(Effect.provideService(atoms.send(input, options, chosen), AtomRegistry.AtomRegistry, registry)),
    [atoms, chosen, registry]
  )
  // The outcome lands in `error`; `sendAsync` is for callers that await it.
  const send = React.useCallback(
    (input: Input, options?: WriteHooks.SendOptions | undefined) => void sendAsync(input, options).catch(() => {}),
    [sendAsync]
  )
  const reset = React.useCallback(() => registry.set(atoms.result, Atom.Reset), [atoms, registry])

  return {
    send,
    sendAsync,
    data: AsyncResult.isSuccess(result) ? result.value : undefined,
    // The error the send failed with, the same `sendAsync` rejects with.
    error: AsyncResult.isFailure(result) ? Cause.squash(result.cause) as E : undefined,
    status: result.waiting
      ? "pending"
      : AsyncResult.isSuccess(result)
      ? "success"
      : AsyncResult.isFailure(result)
      ? "error"
      : "idle",
    isPending: result.waiting,
    steps,
    reset
  }
}
