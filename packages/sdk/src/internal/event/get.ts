import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { getBlockNumber } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Event from "../../Event.ts"
import * as InputError from "../../InputError.ts"
import { fromViem } from "../errors/fromViem.ts"
import { load } from "../name/load.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"
import * as Reader from "../rpc/reader.ts"
import { knownContracts } from "./classify.ts"
import { decodeLogs } from "./decode.ts"
import { type BlockRange, makeScanner } from "./scan.ts"
import { nameLogs } from "./sources.ts"

/**
 * The most `eth_getLogs` requests one read sends unless the caller says otherwise.
 *
 * @internal
 */
export const defaultMaxRequests = 500

/**
 * The chain's latest block number, never cached: a watch polls it.
 *
 * @internal
 */
export const latestBlock = (reader: Reader.Reader): Effect.Effect<bigint, EnsforgeError.EnsforgeError> =>
  Effect.tryPromise({
    try: () => getBlockNumber(reader.client, { cacheTime: 0 }),
    catch: (cause) => fromViem(cause, { ...reader.context, functionName: "eth_blockNumber" })
  })

/**
 * A name's events in `range`, read from the contracts that hold the name at the range's end.
 *
 * @internal
 */
export const history = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  parts: Parts,
  range: BlockRange,
  options: {
    readonly types?: ReadonlyArray<Event.Type> | undefined
    readonly maxRequests?: number | undefined
    readonly context: EnsforgeError.Context
  }
): Effect.fn.Return<Array<Event.Event>, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, { blockNumber: range.toBlock }, options.context))
  const loaded = yield* load(reader, parts)
  const logs = yield* nameLogs(makeScanner(reader, options.maxRequests ?? defaultMaxRequests), loaded, range)
  const events = decodeLogs(knownContracts(ens.deployment), logs, parts.name)
  const { types } = options

  return types === undefined ? events : Arr.filter(events, (event) => types.includes(event.type))
})

/** @internal */
export const get = Effect.fn("Event.get")(function*(
  ens: Ensforge.Ensforge,
  options: Event.get.Parameters
): Effect.fn.Return<Array<Event.Event>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Event.get", ensName: options.name }
  const invalid = (argument: string, input: unknown, detail: string) =>
    new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, input, detail }), ...context })

  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const { fromBlock, maxRequests } = options
  if (maxRequests !== undefined && (!Number.isSafeInteger(maxRequests) || maxRequests < 1)) {
    return yield* invalid("maxRequests", maxRequests, "it is a positive whole number of requests")
  }
  if (fromBlock < BigInt(0)) return yield* invalid("fromBlock", fromBlock, "block numbers start at 0")

  const after = (toBlock: bigint) => invalid("fromBlock", fromBlock, `it is after \`toBlock\` (${toBlock})`)
  const pinned = options.toBlock === undefined || options.toBlock === "latest" ? undefined : options.toBlock
  if (pinned !== undefined && fromBlock > pinned) return yield* after(pinned)

  const toBlock = pinned ?? (yield* latestBlock(yield* Effect.fromResult(Reader.make(ens, {}, context))))
  if (fromBlock > toBlock) return yield* after(toBlock)

  return yield* history(ens, parts, { fromBlock, toBlock }, { types: options.types, maxRequests, context })
})
