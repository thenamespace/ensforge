/**
 * Hooks that set primary names and sign primary-name claims.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectPrimaryName from "@ensforge/sdk/effect/PrimaryName"
import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as PrimaryName from "@ensforge/sdk/PrimaryName"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const setPrimaryName: WriteAtom.Sender<
  PrimaryName.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, PrimaryName.set.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(PrimaryName.set(options), sendOptions),
  sent: (result) => result
}

/**
 * Sets the primary name of an address, on the ENS chain or the L2s a claim names. Reads refresh on the client's chain once the write lands on the plan's chain.
 *
 * @see `PrimaryName.set`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSetPrimaryName = (
  config?: WriteConfig | undefined
): WriteResult<
  PrimaryName.set.Options,
  Write.Write.Result<void>,
  Write.send.ErrorType<Write.Write<void, PrimaryName.set.ErrorType>>
> => useWriteAtom(config?.client, setPrimaryName)

const signClaim: WriteAtom.Sender<
  PrimaryName.signClaim.Parameters,
  PrimaryName.signClaim.ReturnType,
  PrimaryName.signClaim.ErrorType
> = {
  // A signature sends nothing: `onStep` never fires and no read changes.
  run: (options) => EffectPrimaryName.signClaim(options),
  sent: () => undefined
}

/**
 * Signs a claim to a primary name on L2s, for anyone to relay with `useSetPrimaryName`. Sends no transaction and
 * refreshes no read.
 *
 * **Example** (Signing a claim, then relaying it)
 *
 * ```ts
 * import { useSetPrimaryName, useSignClaim } from "@ensforge/react"
 *
 * const signClaim = useSignClaim()
 * const setPrimaryName = useSetPrimaryName()
 *
 * const signed = await signClaim.sendAsync({ name: "alice.eth", chainIds: [8453] })
 * setPrimaryName.send(signed)
 * ```
 *
 * @see `PrimaryName.signClaim`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useSignClaim = (
  config?: WriteConfig | undefined
): WriteResult<PrimaryName.signClaim.Parameters, PrimaryName.signClaim.ReturnType, PrimaryName.signClaim.ErrorType> =>
  useWriteAtom(config?.client, signClaim)
