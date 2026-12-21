/**
 * Hooks that transfer names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Name from "@ensforge/sdk/Name"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const transfer: WriteAtom.Sender<
  Name.transfer.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Name.transfer.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Name.transfer(options), sendOptions),
  sent: (result) => result
}

/**
 * Transfers a name to a new owner.
 *
 * @see `Name.transfer`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useTransferName = (
  config?: WriteConfig | undefined
): WriteResult<
  Name.transfer.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Name.transfer.ErrorType>>
> => useWriteAtom(config?.client, transfer)
