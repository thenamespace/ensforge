import * as Predicate from "effect/Predicate"
import * as Schema from "effect/Schema"
import { createClient, custom, type EIP1193Parameters, RpcRequestError, toHex } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import { type Simulated, SimulatedBlocks } from "./simulation.ts"

const simulatedTags: ReadonlySet<unknown> = new Set(["latest", "pending"])

/**
 * A client whose latest block is `simulated.head`: `eth_call` at it runs in one more `eth_simulateV1` block after
 * the simulated ones, and `eth_blockNumber` and `eth_getBlockByNumber` answer it. Every read built on `eth_call`,
 * multicall and CCIP-Read included, then sees the simulated state. Other requests, and calls at earlier blocks, go
 * to `client`.
 *
 * @internal
 */
export const forkClient = (client: Ensforge.ViemClient, simulated: Simulated): Ensforge.ViemClient => {
  const head = toHex(simulated.head.number)
  const isHead = (block: unknown) => simulatedTags.has(block ?? "latest") || block === head

  const call = async (transaction: unknown): Promise<unknown> => {
    const answer = await client.request({
      method: "eth_simulateV1" as never,
      params: [{
        blockStateCalls: [
          ...simulated.blocks,
          {
            blockOverrides: { number: head, time: toHex(simulated.head.time) },
            calls: [transaction]
          }
        ],
        validation: false
      }, simulated.base] as never
    })
    const blocks = await Schema.decodeUnknownPromise(SimulatedBlocks)(answer)
    const result = blocks.at(-1)?.calls[0]
    if (result === undefined || result.status !== "0x0") return result?.returnData

    // The error an RPC answers a reverting `eth_call` with, so viem decodes the revert and follows CCIP-Read.
    throw new RpcRequestError({
      body: { method: "eth_call" },
      error: { code: 3, message: "execution reverted", data: result.error?.data ?? result.returnData },
      url: "eth_simulateV1"
    })
  }

  return createClient({
    ...(client.chain === undefined ? {} : { chain: client.chain }),
    ...(Predicate.isUndefined(client.ccipRead) ? {} : { ccipRead: client.ccipRead }),
    transport: custom({
      request: ({ method, params }: EIP1193Parameters) => {
        const args = (params ?? []) as ReadonlyArray<unknown>
        if (method === "eth_call" && isHead(args[1])) return call(args[0])
        if (method === "eth_blockNumber") return Promise.resolve(head)
        if (method === "eth_getBlockByNumber" && isHead(args[0])) return Promise.resolve(simulated.head.block)

        return client.request({ method, params } as never)
      }
    })
  })
}
