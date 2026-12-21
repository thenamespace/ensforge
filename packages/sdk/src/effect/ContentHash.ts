/**
 * Content-hash records (ENSIP-7): the IPFS, IPNS, Swarm, Arweave, Onion, Sia, TON ADNL and TON Storage content a name
 * points to, as URIs. The same values as the Promise API.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Result from "effect/Result"
import type { Hex } from "viem"

import * as Root from "../ContentHash.ts"
import type * as Ensforge from "../Ensforge.ts"
import type * as InputError from "../InputError.ts"

/**
 * A content protocol, as its URI scheme.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Protocol = Root.Protocol

/**
 * A decoded content-hash record.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Decoded = Root.Decoded

/**
 * The content-hash record of a URI such as `ipfs://<cid>`; see `ContentHash.encode` in the Promise API.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encode: (uri: string) => Result.Result<Hex, InputError.InputError> = Root.encode

/**
 * The content-hash record of a URI, throwing when it cannot be encoded.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeUnsafe: (uri: string) => Hex = Root.encodeUnsafe

/**
 * The URI a content-hash record encodes; `null` for an empty record.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode: (data: Hex) => Result.Result<Decoded | null, InputError.InputError> = Root.decode

/**
 * The URI a content-hash record encodes, throwing when the bytes are not a content hash.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeUnsafe: (data: Hex) => Decoded | null = Root.decodeUnsafe

/**
 * An HTTP URL for an `ipfs://`, `ipns://`, `bzz://` or `ar://` URI, through public gateways.
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toGatewayUrl: (uri: string, gateways?: Ensforge.Ensforge.Gateways | undefined) => string =
  Root.toGatewayUrl
