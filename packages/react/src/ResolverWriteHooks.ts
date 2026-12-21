/**
 * Hooks that write a name's resolver.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Resolver from "@ensforge/sdk/Resolver"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const setResolver: WriteAtom.Sender<
  Resolver.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Resolver.set.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Resolver.set(options), sendOptions),
  sent: (result) => result
}

/**
 * Sets the resolver of a name.
 *
 * @see `Resolver.set`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSetResolver = (
  config?: WriteConfig | undefined
): WriteResult<
  Resolver.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Resolver.set.ErrorType>>
> => useWriteAtom(config?.client, setResolver)
