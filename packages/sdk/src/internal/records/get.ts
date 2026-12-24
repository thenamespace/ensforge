import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { type Address, encodeFunctionData } from "viem"

import type * as ContentHash from "../../ContentHash.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as CoinType from "../coinType/coinType.ts"
import { resolveGateways } from "../ensforge/config.ts"
import { parts as toParts } from "../name/parts.ts"
import { behindEnsV1Bridge, isEnsV1Bridge } from "../resolver/serving.ts"
import * as Reader from "../rpc/reader.ts"
import { resolveAvatar } from "./avatar.ts"
import { type Output, plan } from "./plan.ts"
import { resolveCalls } from "./resolve.ts"

const ethCoinType = BigInt(60)

/** @internal */
export const read = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Records.ReadParameters,
  selection: Records.Selection,
  operation: string,
  // Whether a record whose lookup failed fails the read; otherwise it is `null` beside the ones that were answered.
  failOnFailedLookup = options.strict === true
): Effect.fn.Return<Output & { readonly resolver: Address | null }, EnsforgeError.EnsforgeError> {
  const context = { operation, ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const planned = yield* plan(parts.node, selection, context)
  // An empty selection still reports the name's resolver: one ETH address call finds it, and its answer is dropped.
  const calls = planned.calls.length > 0 ? planned.calls : [
    encodeFunctionData({ abi: Abis.shared.addressResolver, functionName: "addr", args: [parts.node, ethCoinType] })
  ]

  const { resolver, results } = yield* resolveCalls(reader, parts, calls, options.strict === true)
  const output = yield* planned.assemble(planned.calls.length === 0 ? [] : results, failOnFailedLookup)
  if (resolver === null || !isEnsV1Bridge(reader, resolver)) return { resolver, ...output }

  // The ENSv1 bridge answers for ENSv1 names after the launch: report the ENSv1 resolver it read, as `Resolver.get`
  // does. Only bridged names pay this extra round.
  const served = yield* behindEnsV1Bridge(reader, parts.name)

  return { resolver: served?.address ?? resolver, ...output }
})

// One record, picked from a selection of one; `strict` turns a record that is not set into `RecordNotFound`.
const readOne = <A>(
  ens: Ensforge.Ensforge,
  options: Records.ReadParameters,
  selection: Records.Selection,
  operation: string,
  record: string,
  pick: (output: Output) => A | null | undefined
): Effect.Effect<A | null, EnsforgeError.EnsforgeError> =>
  Effect.flatMap(read(ens, options, selection, operation, true), (output) => {
    const value = pick(output) ?? null
    if (value !== null || options.strict !== true) return Effect.succeed(value)

    return Effect.fail(
      new ResolverError.ResolverError({
        reason: new ResolverError.RecordNotFound({ record }),
        operation,
        ensName: options.name,
        chainId: ens.chain.id
      })
    )
  })

/** @internal */
export const get = Effect.fn("Records.get")(function*(
  ens: Ensforge.Ensforge,
  options: Records.ReadParameters & Records.Selection
): Effect.fn.Return<Output & { readonly resolver: Address | null }, EnsforgeError.EnsforgeError> {
  return yield* read(ens, options, options, "Records.get")
})

/** @internal */
export const getAddress = Effect.fn("Records.getAddress")(function*(
  ens: Ensforge.Ensforge,
  options: Records.getAddress.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  const operation = "Records.getAddress"
  // A chain needs no coin registry; a symbol loads it with the read's plan.
  const coin = options.coin === undefined
    ? ethCoinType
    : Predicate.isObject(options.coin)
    ? yield* Effect.fromResult(CoinType.fromChainId(options.coin.chainId, { operation, ensName: options.name }))
    : options.coin

  return yield* readOne(
    ens,
    options,
    { addresses: [coin] },
    operation,
    `address ${coin}`,
    (output) => output.addresses?.[String(coin)]
  )
})

/** @internal */
export const getText = Effect.fn("Records.getText")(function*(
  ens: Ensforge.Ensforge,
  options: Records.getText.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  return yield* readOne(
    ens,
    options,
    { texts: [options.key] },
    "Records.getText",
    `text ${options.key}`,
    (output) => output.texts?.[options.key]
  )
})

/** @internal */
export const getContentHash = Effect.fn("Records.getContentHash")(function*(
  ens: Ensforge.Ensforge,
  options: Records.ReadParameters
): Effect.fn.Return<ContentHash.Decoded | null, EnsforgeError.EnsforgeError> {
  return yield* readOne(
    ens,
    options,
    { contentHash: true },
    "Records.getContentHash",
    "content hash",
    (output) => output.contentHash
  )
})

// An ENSIP-12 image record, `avatar` or `header` (ENSIP-18), as a URL a browser loads.
const readImage = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Records.getAvatar.Parameters,
  key: "avatar" | "header",
  operation: string
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  // The ETH address comes with the record: an NFT image must belong to it.
  const output = yield* read(ens, options, { texts: [key], addresses: [ethCoinType] }, operation)
  const image = output.texts?.[key] ?? null
  const strict = options.strict === true
  const context = { operation, ensName: options.name, chainId: ens.chain.id }
  if (image === null) {
    if (!strict) return null

    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.RecordNotFound({ record: key }),
      ...context
    })
  }

  const configured = ens.config.gateways
  const gateways = options.gateways === undefined ? configured : resolveGateways({
    ipfs: options.gateways.ipfs ?? configured.ipfs,
    arweave: options.gateways.arweave ?? configured.arweave,
    swarm: options.gateways.swarm ?? configured.swarm
  })
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const resolved = resolveAvatar(reader, image, {
    gateways,
    timeout: options.timeout ?? 10_000,
    owner: (output.addresses?.[String(ethCoinType)] ?? null) as Address | null
  })

  // Without `strict`, an image that does not load, such as one behind a dead gateway, is `null`.
  if (!strict) return yield* Effect.orElseSucceed(resolved, () => null)

  const url = yield* resolved
  if (url === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.RecordInvalid({ record: key, detail: "the record resolves to no image" }),
      ...context
    })
  }

  return url
})

/** @internal */
export const getAvatar = Effect.fn("Records.getAvatar")(function*(
  ens: Ensforge.Ensforge,
  options: Records.getAvatar.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  return yield* readImage(ens, options, "avatar", "Records.getAvatar")
})

/** @internal */
export const getHeader = Effect.fn("Records.getHeader")(function*(
  ens: Ensforge.Ensforge,
  options: Records.getHeader.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  return yield* readImage(ens, options, "header", "Records.getHeader")
})
