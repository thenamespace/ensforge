/**
 * Hooks that read a name's records.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as CoinType from "@ensforge/sdk/CoinType"
import * as Records from "@ensforge/sdk/effect/Records"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseRecords from "@ensforge/sdk/Records"

import * as Read from "./Read.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"
import * as RecordsReads from "./RecordsReads.ts"

/**
 * Reads one text record of a name, such as `url`, `avatar` or `com.twitter`: `null` when it is not set.
 *
 * @see `Records.getText`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useText = (
  options: PromiseRecords.getText.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<string | null, EnsforgeError.EnsforgeError> => useRead(RecordsReads.getText, options, config)

/**
 * Reads the address a name points to, for ETH or another coin: an `Address` for EVM coins, the coin's own format
 * otherwise, and `null` when it is not set.
 *
 * **Details**
 *
 * - It reads under the key of `RecordsReads.getAddress`, so a prefetched address renders here.
 *
 * @see `Records.getAddress`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useAddress = <const C extends CoinType.Input | undefined = undefined>(
  options: PromiseRecords.getAddress.Parameters<C> | undefined,
  config?: ReadConfig | undefined
): ReadResult<PromiseRecords.getAddress.Value<C> | null, EnsforgeError.EnsforgeError> =>
  useRead(Read.make({ key: RecordsReads.getAddress.key, run: Records.getAddress<C> }), options, config)

/**
 * Reads a name's avatar as an image URL a browser loads, with NFT avatars resolved: `null` when it is not set.
 *
 * @see `Records.getAvatar`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useAvatar = (
  options: PromiseRecords.getAvatar.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<string | null, EnsforgeError.EnsforgeError> => useRead(RecordsReads.getAvatar, options, config)

/**
 * Reads a name's header (ENSIP-18) as an image URL a browser loads, resolved as an avatar is: `null` when it is not
 * set.
 *
 * @see `Records.getHeader`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useHeader = (
  options: PromiseRecords.getHeader.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<string | null, EnsforgeError.EnsforgeError> => useRead(RecordsReads.getHeader, options, config)

/**
 * Reads a selection of a name's records in one request. The result has exactly the selected fields.
 *
 * **Details**
 *
 * - It reads under the key of `RecordsReads.get`, so a prefetched selection renders here.
 *
 * **Example** (A profile card)
 *
 * ```ts
 * import { useRecords } from "@ensforge/react"
 *
 * const { data } = useRecords({ name: "nick.eth", texts: ["url", "avatar"], addresses: ["eth"] })
 *
 * data?.texts.url // string | null | undefined
 * data?.addresses.eth // Address | null | undefined
 * ```
 *
 * @see `Records.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useRecords = <const O extends Records.ReadParameters & Records.Selection>(
  options: O | undefined,
  config?: ReadConfig | undefined
): ReadResult<Records.Records<O>, EnsforgeError.EnsforgeError> =>
  useRead(Read.make({ key: RecordsReads.get.key, run: Records.get<O> }), options, config)
