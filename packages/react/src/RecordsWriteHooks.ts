/**
 * Hooks that write a name's records.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Records from "@ensforge/sdk/Records"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const setRecords: WriteAtom.Sender<
  Records.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Records.set.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Records.set(options), sendOptions),
  sent: (result) => result
}

/**
 * Sets a name's records: texts, addresses, content hash and ABIs, in one transaction where the resolver allows it.
 *
 * **Example** (Saving a URL)
 *
 * ```ts
 * import { useSetRecords } from "@ensforge/react"
 *
 * const { send, isPending } = useSetRecords()
 * send({ name: "alice.eth", texts: { url: "https://alice.xyz" } })
 * ```
 *
 * @see `Records.set`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSetRecords = (
  config?: WriteConfig | undefined
): WriteResult<
  Records.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Records.set.ErrorType>>
> => useWriteAtom(config?.client, setRecords)
