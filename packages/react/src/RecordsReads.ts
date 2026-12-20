/**
 * The reads of ENS records (the sdk's `Records` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as ContentHash from "@ensforge/sdk/ContentHash"
import * as Records from "@ensforge/sdk/effect/Records"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseRecords from "@ensforge/sdk/Records"

import * as Read from "./Read.ts"

/**
 * Reads a selection of records of a name in one request.
 *
 * **Details**
 *
 * The `Read` of `Records.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<Records.ReadParameters & Records.Selection, Records.Records, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Records.get", run: Records.get })

/**
 * Reads one address record of a name.
 *
 * **Details**
 *
 * The `Read` of `Records.getAddress` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.getAddress"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getAddress: Read.Read<PromiseRecords.getAddress.Parameters, string | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Records.getAddress", run: Records.getAddress })

/**
 * Reads one text record of a name.
 *
 * **Details**
 *
 * The `Read` of `Records.getText` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.getText"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getText: Read.Read<PromiseRecords.getText.Parameters, string | null, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Records.getText", run: Records.getText })

/**
 * Reads the content hash of a name.
 *
 * **Details**
 *
 * The `Read` of `Records.getContentHash` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.getContentHash"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getContentHash: Read.Read<
  Records.ReadParameters,
  ContentHash.Decoded | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Records.getContentHash", run: Records.getContentHash })

/**
 * Reads the avatar of a name as a URL a browser loads.
 *
 * **Details**
 *
 * The `Read` of `Records.getAvatar` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.getAvatar"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getAvatar: Read.Read<PromiseRecords.getAvatar.Parameters, string | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Records.getAvatar", run: Records.getAvatar })

/**
 * Reads the header image of a name as a URL a browser loads.
 *
 * **Details**
 *
 * The `Read` of `Records.getHeader` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Records.getHeader"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getHeader: Read.Read<PromiseRecords.getHeader.Parameters, string | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Records.getHeader", run: Records.getHeader })
