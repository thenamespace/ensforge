/**
 * Hooks that register and renew names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Registration from "@ensforge/sdk/Registration"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const register: WriteAtom.Sender<
  Registration.RegisterOptions,
  Write.Write.Result<Registration.register.Output>,
  Write.send.ErrorType<Write.Write<Registration.register.Output, Registration.register.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Registration.register(options), sendOptions),
  sent: (result) => result
}

/**
 * Registers names: commits, waits the commitment age, then registers. The wait shows in `steps` as a `waiting` event.
 *
 * **Example** (Registering with progress)
 *
 * ```ts
 * import { useRegister } from "@ensforge/react"
 * import { Registration } from "@ensforge/sdk"
 *
 * const { send, steps } = useRegister()
 * send({ names: "alice.eth", duration: Registration.years(1) })
 * const waiting = steps.at(-1)?.status === "waiting"
 * ```
 *
 * @see `Registration.register`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useRegister = (
  config?: WriteConfig | undefined
): WriteResult<
  Registration.RegisterOptions,
  Write.Write.Result<Registration.register.Output>,
  Write.send.ErrorType<Write.Write<Registration.register.Output, Registration.register.ErrorType>>
> => useWriteAtom(config?.client, register)

const renew: WriteAtom.Sender<
  Registration.renew.Options,
  Write.Write.Result<Registration.renew.Output>,
  Write.send.ErrorType<Write.Write<Registration.renew.Output, Registration.renew.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Registration.renew(options), sendOptions),
  sent: (result) => result
}

/**
 * Renews names.
 *
 * @see `Registration.renew`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useRenew = (
  config?: WriteConfig | undefined
): WriteResult<
  Registration.renew.Options,
  Write.Write.Result<Registration.renew.Output>,
  Write.send.ErrorType<Write.Write<Registration.renew.Output, Registration.renew.ErrorType>>
> => useWriteAtom(config?.client, renew)
