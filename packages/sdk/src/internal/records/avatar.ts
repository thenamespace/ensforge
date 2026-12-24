import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Address, getAddress, isAddress, isAddressEqual, maxUint256, toHex } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import { redactUrl } from "../errors/redact.ts"
import { readContract } from "../rpc/readContract.ts"
import { on, type Reader } from "../rpc/reader.ts"

// A CIDv0 (`Qm…`, 46 characters) or a base32 CIDv1 (`bafy…`) without a scheme.
const bareCid = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,})(\/.*)?$/u
const nftReference = /^eip155:(\d+)\/(erc721|erc1155):(0x[0-9a-f]{40})\/(\d+)$/iu

/**
 * An avatar or metadata URI as a URL a browser loads: `http(s)` and `data:` pass through, and `ipfs://`, `ipns://`,
 * `ar://` and bare CIDs go through the gateways. `undefined` for anything else.
 *
 * @internal
 */
export const toHttpUrl = (uri: string, gateways: Ensforge.Ensforge.Config["gateways"]): string | undefined => {
  const value = Str.trim(uri)
  if (/^(https?:|data:)/iu.test(value)) return value

  const ipfs = /^ipfs:\/\/(?:ipfs\/)?(.+)$/iu.exec(value) ?? /^\/ipfs\/(.+)$/u.exec(value)
  if (ipfs !== null) return `${gateways.ipfs}/ipfs/${ipfs[1]}`

  const ipns = /^ipns:\/\/(?:ipns\/)?(.+)$/iu.exec(value) ?? /^\/ipns\/(.+)$/u.exec(value)
  if (ipns !== null) return `${gateways.ipfs}/ipns/${ipns[1]}`

  const arweave = /^ar:\/\/(.+)$/iu.exec(value)
  if (arweave !== null) return `${gateways.arweave}/${arweave[1]}`

  return bareCid.test(value) ? `${gateways.ipfs}/ipfs/${value}` : undefined
}

const fetchJson = (
  url: string,
  timeout: number,
  context: EnsforgeError.Context
): Effect.Effect<unknown, GatewayError.GatewayError> => {
  const failed = (reason: GatewayError.Reason) => new GatewayError.GatewayError({ reason, ...context })
  // A body that is not JSON is the server's fault; a request that fails or times out may pass on a retry.
  const invalid = (cause: unknown) =>
    failed(
      cause instanceof SyntaxError
        ? new GatewayError.GatewayResponseInvalid({
          url: redactUrl(url),
          detail: "the NFT metadata is not JSON",
          cause
        })
        : new GatewayError.GatewayRequestFailed({ url: redactUrl(url), detail: "the NFT metadata did not load", cause })
    )

  return Effect.tryPromise({
    // The interruption signal and the timeout both cancel the request and its body, so the body is read here.
    try: (signal) =>
      fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) }).then((response) =>
        response.ok ? response.json().then((body: unknown) => ({ response, body })) : { response, body: undefined }
      ),
    catch: invalid
  }).pipe(
    Effect.flatMap(({ response, body }) =>
      response.ok
        ? Effect.succeed(body)
        : Effect.fail(failed(new GatewayError.GatewayRequestFailed({ url: redactUrl(url), status: response.status })))
    )
  )
}

const inlineJson = /^data:application\/json((?:;[^,;]*)*),(.*)$/isu

// Metadata a token URI holds itself, as on-chain NFTs return it: a `data:application/json` URL or the bare JSON.
// `undefined` for a URI to fetch, and `{ json: undefined }` for inline metadata that does not parse. `fetch` would
// read a plain data URL wrong: it ends the body at a `#`, as in SVG colours, and percent-decodes what was not encoded.
const inlineMetadata = (uri: string): { readonly json: unknown } | undefined => {
  const value = Str.trim(uri)
  const match = inlineJson.exec(value)
  if (match === null && !Str.startsWith("{")(value)) return undefined

  const [, parameters = "", body = value] = match ?? []
  // Base64 JSON, raw JSON, or percent-encoded JSON, in that order.
  const json = /;base64$/iu.test(parameters)
    ? Result.flatMap(Base64.decodeString(body), (text) => Result.try(() => JSON.parse(text) as unknown))
    : Result.orElse(
      Result.try(() => JSON.parse(body) as unknown),
      () => Result.try(() => JSON.parse(decodeURIComponent(body)) as unknown)
    )

  return { json: Result.getOrUndefined(json) }
}

// The image of NFT metadata: `image`, `image_url`, or an inline SVG in `image_data`.
const imageOf = (metadata: unknown): string | undefined => {
  if (!Predicate.isObject(metadata)) return undefined

  const fields = metadata as { readonly image?: unknown; readonly image_url?: unknown; readonly image_data?: unknown }
  if (Predicate.isString(fields.image) && fields.image !== "") return fields.image
  if (Predicate.isString(fields.image_url) && fields.image_url !== "") return fields.image_url
  if (Predicate.isString(fields.image_data) && fields.image_data !== "") {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(fields.image_data)}`
  }

  return undefined
}

/**
 * An avatar record (ENSIP-12) as a URL a browser loads. An NFT avatar counts only when `owner`, the name's ETH
 * address, holds the token: its metadata is fetched and its image used. The token is read on its own chain, and
 * answers `null` when the client does not reach it.
 *
 * @internal
 */
export const resolveAvatar = Effect.fnUntraced(function*(
  reader: Reader,
  value: string,
  options: {
    readonly gateways: Ensforge.Ensforge.Config["gateways"]
    readonly timeout: number
    readonly owner: Address | null
  }
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  const match = nftReference.exec(Str.trim(value))
  if (match === null) return toHttpUrl(value, options.gateways) ?? null

  const [, chainId = "", standard = "", contract = "", id = ""] = match
  const owner = options.owner
  if (owner === null || !isAddress(contract, { strict: false })) return null

  const chain = Number(chainId) === reader.chainId ? Result.succeed(reader) : on(reader, Number(chainId))
  if (Result.isFailure(chain)) return null

  const nft = chain.success
  const address = getAddress(contract)
  const tokenId = BigInt(id)
  if (tokenId > maxUint256) return null

  const erc721 = Str.toLowerCase(standard) === "erc721"
  const { owned, uri } = yield* Effect.all({
    owned: erc721
      ? readContract(nft, { address, abi: Abis.shared.erc721, functionName: "ownerOf", args: [tokenId] }).pipe(
        Effect.map((holder) => isAddressEqual(holder, owner))
      )
      : readContract(nft, {
        address,
        abi: Abis.shared.erc1155,
        functionName: "balanceOf",
        args: [owner, tokenId]
      }).pipe(Effect.map((balance) => balance > BigInt(0))),
    uri: erc721
      ? readContract(nft, { address, abi: Abis.shared.erc721, functionName: "tokenURI", args: [tokenId] })
      : readContract(nft, { address, abi: Abis.shared.erc1155, functionName: "uri", args: [tokenId] })
  }, { concurrency: "unbounded" })
  if (!owned) return null

  // ERC-1155 metadata URIs may hold `{id}`: the token ID as 64 lowercase hex digits.
  const metadataUri = Str.replaceAll("{id}", Str.slice(2)(toHex(tokenId, { size: 32 })))(uri)
  const inline = inlineMetadata(metadataUri)
  let metadata = inline?.json
  if (inline === undefined) {
    const metadataUrl = toHttpUrl(metadataUri, options.gateways)
    if (metadataUrl === undefined) return null

    metadata = yield* fetchJson(metadataUrl, options.timeout, reader.context)
  }

  const image = imageOf(metadata)

  return image === undefined ? null : toHttpUrl(image, options.gateways) ?? null
})
