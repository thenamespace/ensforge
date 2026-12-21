/**
 * Hooks that write ENSv2 registries.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Registry from "@ensforge/sdk/Registry"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const replaceRegistry: WriteAtom.Sender<
  Registry.replace.Options,
  Write.Write.Result<Registry.replace.Value>,
  Write.send.ErrorType<Write.Write<Registry.replace.Value, Registry.replace.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Registry.replace(options), sendOptions),
  sent: (result) => result
}

/**
 * Moves a name's subnames to a new registry and makes it the name's subregistry.
 *
 * @see `Registry.replace`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useReplaceRegistry = (
  config?: WriteConfig | undefined
): WriteResult<
  Registry.replace.Options,
  Write.Write.Result<Registry.replace.Value>,
  Write.send.ErrorType<Write.Write<Registry.replace.Value, Registry.replace.ErrorType>>
> => useWriteAtom(config?.client, replaceRegistry)
