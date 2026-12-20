/**
 * Content-hash records (ENSIP-7): the IPFS, IPNS, Swarm, Arweave, Onion, Sia, TON ADNL and TON Storage content a name
 * points to, as URIs.
 *
 * **Details**
 *
 * The helpers that can fail come as pairs: `x` returns a `Result`, `xUnsafe` throws its `InputError`. Both APIs
 * export the same values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import type { Hex } from "viem"

import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as internal from "./internal/contentHash/contentHash.ts"
import { resolveGateways } from "./internal/ensforge/config.ts"

/**
 * A content protocol, as its URI scheme. `adnl` is a TON site's ADNL address and `tonstorage` a TON Storage bag ID,
 * each 32 bytes written as 64 hex digits.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Protocol = "ipfs" | "ipns" | "bzz" | "onion" | "onion3" | "sia" | "ar" | "adnl" | "tonstorage"

/**
 * A decoded content-hash record.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Decoded {
  readonly protocol: Protocol
  /** The content's address within its protocol, such as an IPFS CID. */
  readonly value: string
  /** `<protocol>://<value>`. */
  readonly uri: string
}

/**
 * The content-hash record of a URI such as `ipfs://<cid>`.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidContentHash`) for a URI whose scheme is not a `Protocol`, or whose content address
 * the protocol rejects.
 *
 * **Example** (Encoding an IPFS URI)
 *
 * ```ts import.meta.vitest
 * import { ContentHash } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const uri = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
 *
 * Result.getOrThrow(ContentHash.encode(uri)).slice(0, 10) // => "0xe3010170"
 * Result.isFailure(ContentHash.encode("https://example.com")) // => true
 * ```
 *
 * @see encodeUnsafe
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encode = (uri: string): Result.Result<Hex, InputError.InputError> => internal.encode(uri)

/**
 * The content-hash record of a URI, throwing when it cannot be encoded.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidContentHash`) for an unknown scheme or a content address the protocol rejects.
 *
 * **Example** (Encoding an IPFS URI)
 *
 * ```ts import.meta.vitest
 * import { ContentHash } from "@ensforge/sdk"
 *
 * const uri = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
 *
 * ContentHash.encodeUnsafe(uri).startsWith("0xe3010170") // => true
 * ```
 *
 * @see encode
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const encodeUnsafe = (uri: string): Hex => Result.getOrThrow(encode(uri))

/**
 * The URI a content-hash record encodes.
 *
 * **Details**
 *
 * Succeeds with `null` for an empty record (`0x`). Fails with `InputError` (`InvalidContentHash`) for bytes that are
 * not a content hash of a known protocol.
 *
 * **Example** (Round trip)
 *
 * ```ts import.meta.vitest
 * import { ContentHash } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const uri = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
 * const decoded = Result.getOrThrow(ContentHash.decode(ContentHash.encodeUnsafe(uri)))
 *
 * decoded?.protocol // => "ipfs"
 * decoded?.uri === uri // => true
 * Result.getOrThrow(ContentHash.decode("0x")) // => null
 * ```
 *
 * @see decodeUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decode = (data: Hex): Result.Result<Decoded | null, InputError.InputError> => internal.decode(data)

/**
 * The URI a content-hash record encodes, throwing when the bytes are not a content hash.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidContentHash`) for bytes that are not a content hash of a known protocol.
 *
 * **Example** (An empty record)
 *
 * ```ts import.meta.vitest
 * import { ContentHash } from "@ensforge/sdk"
 *
 * ContentHash.decodeUnsafe("0x") // => null
 * ```
 *
 * @see decode
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const decodeUnsafe = (data: Hex): Decoded | null => Result.getOrThrow(decode(data))

/**
 * An HTTP URL for an `ipfs://`, `ipns://`, `bzz://` or `ar://` URI, through public gateways; other URIs come back as
 * they are.
 *
 * **Details**
 *
 * `gateways` overrides each default gateway it sets (`https://ipfs.io`, `https://arweave.net`,
 * `https://api.gateway.ethswarm.org`).
 *
 * **Example** (Gateway URLs)
 *
 * ```ts import.meta.vitest
 * import { ContentHash } from "@ensforge/sdk"
 *
 * ContentHash.toGatewayUrl("ipfs://bafy") // => "https://ipfs.io/ipfs/bafy"
 * ContentHash.toGatewayUrl("ar://tx", { arweave: "https://ar.example/" }) // => "https://ar.example/tx"
 * ContentHash.toGatewayUrl("onion://abc") // => "onion://abc"
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const toGatewayUrl = (uri: string, gateways?: Ensforge.Ensforge.Gateways | undefined): string =>
  internal.toGatewayUrl(uri, resolveGateways(gateways))
