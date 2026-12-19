import * as Arr from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Request from "effect/Request"
import * as RequestResolver from "effect/RequestResolver"
import type { Abi, Address, BlockTag, Hex } from "viem"
import { multicall } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"

/**
 * A read that failed, with viem's error as it came: `readContract` translates it, and its callers that tolerate
 * reverts look at it first.
 *
 * @internal
 */
export class ReadFailure extends Data.TaggedError("ReadFailure")<{ readonly cause: unknown }> {}

/**
 * One contract read waiting to be batched.
 *
 * @internal
 */
export class ContractRead extends Request.Class<
  {
    readonly address: Address
    readonly abi: Abi
    readonly functionName: string
    readonly args: ReadonlyArray<unknown>
    /** The encoded call, to size chunks. */
    readonly callData: Hex
    readonly blockNumber: bigint | undefined
    /** Used when `blockNumber` is undefined. */
    readonly blockTag: BlockTag
  },
  unknown,
  ReadFailure
> {}

// Chunks of at most `batchSize` calldata bytes; a larger read goes alone.
const chunk = <E extends { readonly request: ContractRead }>(
  entries: ReadonlyArray<E>,
  batchSize: number
): Array<Array<E>> => {
  const chunks: Array<Array<E>> = []
  let current: Array<E> = []
  let size = 0
  for (const entry of entries) {
    const callSize = (entry.request.callData.length - 2) / 2
    if (current.length > 0 && size + callSize > batchSize) {
      chunks.push(current)
      current = []
      size = 0
    }
    current.push(entry)
    size += callSize
  }
  if (current.length > 0) chunks.push(current)

  return chunks
}

/**
 * The multicall batcher of one chain's client. Effect collects requests per resolver value, including the requests
 * of separate Promise calls made in the same tick, so each client keeps one per chain.
 *
 * @internal
 */
export const makeResolver = (
  client: Ensforge.ViemClient,
  options: { readonly batchSize: number; readonly wait: number }
): RequestResolver.RequestResolver<ContractRead> => {
  const resolver = RequestResolver.makeGrouped<ContractRead, string>({
    key: ({ request }) =>
      request.blockNumber === undefined ? `tag:${request.blockTag}` : `number:${request.blockNumber}`,
    resolver: Effect.fnUntraced(function*(entries) {
      const { request: first } = entries[0]
      const block = first.blockNumber === undefined
        ? { blockTag: first.blockTag }
        : { blockNumber: first.blockNumber }

      yield* Effect.forEach(
        chunk(entries, options.batchSize),
        (group) =>
          Effect.tryPromise({
            try: () =>
              multicall(client, {
                contracts: Arr.map(group, ({ request }) => ({
                  address: request.address,
                  abi: request.abi,
                  functionName: request.functionName,
                  args: request.args
                })),
                allowFailure: true,
                batchSize: 0,
                ...block
              }),
            catch: (cause) => new ReadFailure({ cause })
          }).pipe(
            Effect.match({
              onFailure: (failure) => {
                for (const entry of group) entry.completeUnsafe(Exit.fail(failure))
              },
              onSuccess: (results) => {
                for (const [index, entry] of group.entries()) {
                  const result = results[index]
                  entry.completeUnsafe(
                    result?.status === "success"
                      ? Exit.succeed(result.result)
                      : Exit.fail(new ReadFailure({ cause: result?.error }))
                  )
                }
              }
            })
          ),
        { concurrency: "unbounded", discard: true }
      )
    })
  })

  return options.wait > 0 ? RequestResolver.setDelay(resolver, options.wait) : resolver
}
