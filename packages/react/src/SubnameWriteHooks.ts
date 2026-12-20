/**
 * Hooks that create subnames.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Subname from "@ensforge/sdk/Subname"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const createSubname: WriteAtom.Sender<
  Subname.create.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Subname.create.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Subname.create(options), sendOptions),
  sent: (result) => result
}

/**
 * Creates a subname. Reads of the parent's subnames refresh once the indexer reports the write's block.
 *
 * @see `Subname.create`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useCreateSubname = (
  config?: WriteConfig | undefined
): WriteResult<
  Subname.create.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Subname.create.ErrorType>>
> => useWriteAtom(config?.client, createSubname)
