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
import * as React from "react"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { SendOptions, WriteConfig, WriteResult } from "./WriteHooks.ts"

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

const setTypedRecords: WriteAtom.Sender<
  Records.setTyped.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Records.set.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Records.setTyped(options), sendOptions),
  sent: (result) => result
}

/**
 * Sets the records a `Records.Schema` declares, encoded from their types: a `useSetRecords` write.
 *
 * **Details**
 *
 * - `send` takes the options of `Records.setTyped` without `schema`: the name and the typed records.
 * - A value its codec does not encode fails the send with `InputError` (`InvalidRecordValue`).
 *
 * **Example** (Saving an app's settings)
 *
 * ```ts
 * import { useSetTypedRecords } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk"
 * import { Schema } from "effect"
 *
 * const Profile = Records.schema({
 *   texts: { "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.String })) }
 * })
 *
 * const { send } = useSetTypedRecords(Profile)
 * send({ name: "alice.eth", records: { texts: { "com.example.settings": { theme: "dark" } } } })
 * ```
 *
 * @see `Records.setTyped`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSetTypedRecords = <S extends Records.Schema>(
  schema: S,
  config?: WriteConfig | undefined
): WriteResult<
  Omit<Records.setTyped.Options<S>, "schema">,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, Records.set.ErrorType>>
> => {
  const result = useWriteAtom(config?.client, setTypedRecords)
  const { send: sendWith, sendAsync: sendAsyncWith } = result
  const send = React.useCallback(
    (input: Omit<Records.setTyped.Options<S>, "schema">, options?: SendOptions | undefined) =>
      sendWith({ ...input, schema }, options),
    [sendWith, schema]
  )
  const sendAsync = React.useCallback(
    (input: Omit<Records.setTyped.Options<S>, "schema">, options?: SendOptions | undefined) =>
      sendAsyncWith({ ...input, schema }, options),
    [sendAsyncWith, schema]
  )

  return { ...result, send, sendAsync }
}
