import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import { type Address, formatLog, type Hex, type Log, numberToHex } from "viem"

import * as ChainError from "../../ChainError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { causes, field, isForeign } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"
import { ReadFailure } from "../rpc/batch.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * One `eth_getLogs` filter: the emitters, and each topic position as any (`null`), one value, or one of several.
 *
 * @internal
 */
export interface LogQuery {
  readonly address: ReadonlyArray<Address>
  readonly topics: ReadonlyArray<Hex | ReadonlyArray<Hex> | null>
}

/**
 * A block range, both ends included.
 *
 * @internal
 */
export interface BlockRange {
  readonly fromBlock: bigint
  readonly toBlock: bigint
}

/**
 * The `eth_getLogs` requests of one read: where they go, how many are left, and the widest range the provider
 * accepted, so later chunks start at that span instead of splitting again.
 *
 * @internal
 */
export interface Scanner {
  readonly reader: Reader
  readonly maxRequests: number
  sent: number
  span: bigint | undefined
}

/** @internal */
export const makeScanner = (reader: Reader, maxRequests: number): Scanner => ({
  reader,
  maxRequests,
  sent: 0,
  span: undefined
})

// Providers reject wide ranges with messages such as "block range", "query returned more than 10000 results" or "up
// to a 10 block range": each means "split and retry".
const rangeError = /range|limit|too many|more than|exceed|max.*block|block.*max|10000/i
// Rate limits also say "limit" or "exceeded", and are not range errors.
const rateLimit = /rate.?limit|too many requests|per.second/i
// -32005 (limit exceeded) is a rate limit unless the message names what was too large.
const limitExceeded = -32005
const sizeLimit = /range|block|result|log/i

const isRangeError = (error: unknown): boolean => {
  const chain = [...causes(error)]
  const codes = Arr.flatMap(chain, (cause) => [
    field(cause, "code", Predicate.isNumber),
    field(cause, "status", Predicate.isNumber)
  ])
  // What the provider said. viem keeps it in `details`: its `message` also holds the URL and the request body, whose
  // hex can spell any number.
  const said = Arr.join(
    Arr.map(chain, (cause) =>
      field(cause, "details", Predicate.isString)
        ?? (isForeign(cause) ? "" : field(cause, "message", Predicate.isString) ?? "")),
    " "
  )
  if (codes.includes(429) || rateLimit.test(said)) return false

  return codes.includes(limitExceeded) ? sizeLimit.test(said) : rangeError.test(said)
}

const tooLarge = (scanner: Scanner, detail: string, cause?: unknown) =>
  new ChainError.ChainError({
    reason: new ChainError.LogRangeTooLarge({ detail, cause }),
    ...scanner.reader.context,
    functionName: "eth_getLogs"
  })

const byPosition = Order.combine(
  Order.mapInput(Order.BigInt, (log: Log) => log.blockNumber ?? BigInt(0)),
  Order.mapInput(Order.Number, (log: Log) => log.logIndex ?? 0)
)

const request = (scanner: Scanner, query: LogQuery, range: BlockRange) =>
  Effect.tryPromise({
    try: () =>
      scanner.reader.client.request({
        method: "eth_getLogs",
        params: [{
          address: [...query.address],
          topics: Arr.map(query.topics, (topic) => Predicate.isString(topic) || topic === null ? topic : [...topic]),
          fromBlock: numberToHex(range.fromBlock),
          toBlock: numberToHex(range.toBlock)
        }]
      }),
    catch: (cause) => new ReadFailure({ cause })
  })

const scanRange: (
  scanner: Scanner,
  query: LogQuery,
  range: BlockRange
) => Effect.Effect<Array<Log>, EnsforgeError.EnsforgeError> = Effect.fnUntraced(function*(scanner, query, range) {
  if (scanner.sent >= scanner.maxRequests) {
    return yield* tooLarge(scanner, `it needs more than ${scanner.maxRequests} eth_getLogs requests`)
  }
  scanner.sent += 1

  const result = yield* Effect.result(request(scanner, query, range))
  if (result._tag === "Success") return Arr.map(result.success, (log) => formatLog(log))

  const { cause } = result.failure
  if (!isRangeError(cause)) {
    return yield* fromViem(cause, { ...scanner.reader.context, functionName: "eth_getLogs" })
  }
  if (range.fromBlock === range.toBlock) {
    return yield* tooLarge(scanner, `block ${range.fromBlock} alone has more logs than the provider returns`, cause)
  }

  const middle = range.fromBlock + (range.toBlock - range.fromBlock) / BigInt(2)
  const span = middle - range.fromBlock + BigInt(1)
  if (scanner.span === undefined || span < scanner.span) scanner.span = span
  const left = yield* scanRange(scanner, query, { fromBlock: range.fromBlock, toBlock: middle })
  const right = yield* scanRange(scanner, query, { fromBlock: middle + BigInt(1), toBlock: range.toBlock })

  return [...left, ...right]
})

/**
 * The logs matching `queries` in `range`, once each, in chain order. Ranges the provider rejects are split in half
 * until it accepts them. Fails with `ChainError` (`LogRangeTooLarge`) rather than send more than the scanner's
 * `maxRequests`.
 *
 * @internal
 */
export const scanLogs = Effect.fnUntraced(function*(
  scanner: Scanner,
  queries: ReadonlyArray<LogQuery>,
  range: BlockRange
): Effect.fn.Return<Array<Log>, EnsforgeError.EnsforgeError> {
  const logs: Array<Log> = []
  for (const query of queries) {
    if (query.address.length === 0) continue

    // Each chunk starts after the previous one, whose range may have been split below the span within it.
    for (let from = range.fromBlock; from <= range.toBlock;) {
      const span = scanner.span ?? range.toBlock - range.fromBlock + BigInt(1)
      const to = from + span - BigInt(1) < range.toBlock ? from + span - BigInt(1) : range.toBlock
      logs.push(...yield* scanRange(scanner, query, { fromBlock: from, toBlock: to }))
      from = to + BigInt(1)
    }
  }

  return inChainOrder(logs)
})

/**
 * Logs once each, in chain order: one log can match several queries.
 *
 * @internal
 */
export const inChainOrder = (logs: ReadonlyArray<Log>): Array<Log> =>
  Arr.sort(new Map(Arr.map(logs, (log) => [`${log.transactionHash}:${log.logIndex}`, log])).values(), byPosition)
