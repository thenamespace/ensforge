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
import * as Result from "effect/Result"
import * as React from "react"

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
  // The read's value type is every coin's; `C` names the one asked for.
  useRead(RecordsReads.getAddress, options, config) as ReadResult<
    PromiseRecords.getAddress.Value<C> | null,
    EnsforgeError.EnsforgeError
  >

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
  // The answer has exactly the fields `O` selects, which the shared read's type leaves optional.
  useRead(RecordsReads.get, options, config) as ReadResult<Records.Records<O>, EnsforgeError.EnsforgeError>

/**
 * Reads the records a `Records.Schema` declares, decoded into its types: each record with its type, or `null` when
 * it is not set.
 *
 * **Details**
 *
 * - It reads the schema's `selection` under the key of `RecordsReads.get`, so a prefetched selection renders here,
 *   and decodes the answer as `Records.decodeTyped` does.
 * - A record its codec does not decode turns the result into an error: `ResolverError` (`RecordInvalid`).
 *
 * **Example** (An app's settings)
 *
 * ```ts
 * import { useTypedRecords } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk"
 * import { Schema } from "effect"
 *
 * const Profile = Records.schema({
 *   texts: { "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.String })) }
 * })
 *
 * const { data } = useTypedRecords({ name: "nick.eth", schema: Profile })
 *
 * data?.texts["com.example.settings"]?.theme // string | undefined
 * ```
 *
 * @see `Records.getTyped`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useTypedRecords = <S extends Records.Schema>(
  options: PromiseRecords.getTyped.Parameters<S> | undefined,
  config?: ReadConfig | undefined
): ReadResult<Records.Typed<S>, EnsforgeError.EnsforgeError> => {
  const { schema, ...parameters } = options ?? {}
  const read = useRead(
    RecordsReads.get,
    options === undefined || schema === undefined
      ? undefined
      : { ...parameters, name: options.name, ...schema.selection },
    config
  )
  const decoded = React.useMemo(
    () => schema === undefined || read.data === undefined ? undefined : Records.decodeTyped(schema, read.data),
    [schema, read.data]
  )

  if (decoded === undefined) return { ...read, data: undefined }
  if (Result.isFailure(decoded)) return { ...read, data: undefined, error: decoded.failure, status: "error" }

  return { ...read, data: decoded.success }
}
