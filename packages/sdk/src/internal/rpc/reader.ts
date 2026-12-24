import * as Result from "effect/Result"
import type { BlockTag } from "viem"

import type * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { clientOf } from "../ensforge/ensforge.ts"

/**
 * Where one read runs: the client and chain, the block, the CCIP-Read gateways, and the context its errors carry.
 *
 * @internal
 */
export interface Reader {
  readonly ens: Ensforge.Ensforge
  readonly chainId: number
  readonly client: Ensforge.ViemClient
  readonly blockNumber: bigint | undefined
  /** The tag to read at when `blockNumber` is undefined. */
  readonly blockTag: BlockTag
  /** Whether the caller chose the block: answers about the past are not remembered. */
  readonly pinned: boolean
  /** The gateways CCIP-Read lookups go to, when the call or the client sets them. */
  readonly gatewayUrls: ReadonlyArray<string> | undefined
  /**
   * For a write sent with others, the plans of the writes before it, in order. They land first, so what they change is
   * what this write runs against, though the chain does not show it yet. Empty for a read.
   */
  readonly earlier: ReadonlyArray<Plan.Plan>
  readonly context: EnsforgeError.Context
}

/**
 * The reader of one call on the client's ENS chain.
 *
 * @internal
 */
export const make = (
  ens: Ensforge.Ensforge,
  options: Ensforge.Ensforge.ReadOptions,
  context: EnsforgeError.Context
): Result.Result<Reader, ConfigError.ConfigError> => {
  const chainId = ens.chain.id
  const { ccipRead } = ens.config
  const configured = ccipRead === false || ccipRead.gatewayUrls.length === 0 ? undefined : ccipRead.gatewayUrls

  return Result.map(clientOf(ens, chainId), (client) => ({
    ens,
    chainId,
    client,
    blockNumber: options.blockNumber,
    blockTag: options.blockTag ?? ens.config.blockTag,
    pinned: options.blockNumber !== undefined || options.blockTag !== undefined,
    gatewayUrls: options.gatewayUrls ?? configured,
    earlier: [],
    context: { ...context, chainId }
  }))
}

/**
 * The same read on another chain, at its latest block: block numbers and tags of one chain mean nothing on another.
 *
 * @internal
 */
export const on = (reader: Reader, chainId: number): Result.Result<Reader, ConfigError.ConfigError> =>
  Result.map(
    clientOf(reader.ens, chainId),
    (client) => ({
      ...reader,
      chainId,
      client,
      blockNumber: undefined,
      blockTag: "latest",
      context: { ...reader.context, chainId }
    })
  )

/**
 * The block of a read, as viem takes it.
 *
 * @internal
 */
export const blockOf = (
  reader: Reader
): { readonly blockNumber: bigint } | { readonly blockTag: BlockTag } =>
  reader.blockNumber === undefined ? { blockTag: reader.blockTag } : { blockNumber: reader.blockNumber }
