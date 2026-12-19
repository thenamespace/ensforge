import * as Effect from "effect/Effect"
import {
  ccipRequest,
  type Chain,
  ContractFunctionExecutionError,
  createPublicClient,
  custom,
  type EIP1193RequestFn,
  type Hex,
  http
} from "viem"
import { normalize } from "viem/ens"

import { SetupError } from "../errors.ts"

/**
 * What one network's resolutions did at a pinned block: every `eth_call` (CCIP-Read callbacks too) and every gateway
 * answer. `packages/sdk/test/devnet/modules/captures.ts` reads it back.
 */
export interface Recording {
  readonly chainId: number
  readonly blockNumber: string
  readonly timestamp: string
  readonly names: ReadonlyArray<string>
  readonly calls: ReadonlyArray<{ readonly to: Hex; readonly data: Hex }>
  readonly answers: ReadonlyArray<{
    readonly urls: ReadonlyArray<string>
    readonly sender: Hex
    readonly data: Hex
    readonly response: Hex
  }>
}

/**
 * Resolves each of `names`' address on `chain` at its finalized block, through viem and the Universal Resolver, and
 * records the calls and the gateway answers. A resolution that reverts is recorded like one that succeeds: the
 * failure is what some tests replay. Errors never carry `url`.
 */
export const record = Effect.fnUntraced(function*(options: {
  readonly chain: Chain
  readonly url: string
  readonly names: ReadonlyArray<string>
}) {
  const { chain, url } = options
  const failed = (step: string) => (cause: unknown) =>
    SetupError.make({
      message: `${chain.name}: ${step} failed: ${
        cause instanceof Error && "shortMessage" in cause ? String(cause.shortMessage) : String(cause)
      }`.replaceAll(url, "<rpc>")
    })

  const upstream = http(url)({ chain })
  const block = yield* Effect.tryPromise({
    try: () => createPublicClient({ chain, transport: http(url) }).getBlock({ blockTag: "finalized" }),
    catch: failed("reading the finalized block")
  })

  const calls = new Map<string, { readonly to: Hex; readonly data: Hex }>()
  const answers = new Map<string, Recording["answers"][number]>()
  // viem's `request` is generic over every RPC method; this one only watches `eth_call` on its way through.
  const request = ((args: { readonly method: string; readonly params?: unknown }) => {
    if (args.method === "eth_call") {
      const [call] = args.params as readonly [{ readonly to: Hex; readonly data: Hex }]
      calls.set(`${call.to}:${call.data}`, { to: call.to, data: call.data })
    }

    return upstream.request(args as never)
  }) as EIP1193RequestFn
  const client = createPublicClient({
    chain,
    transport: custom({ request }),
    ccipRead: {
      request: (parameters) =>
        ccipRequest(parameters).then((response) => {
          answers.set(`${parameters.sender}:${parameters.data}`, { ...parameters, response })

          return response
        })
    }
  })

  for (const name of options.names) {
    yield* Effect.tryPromise({
      try: () =>
        client.getEnsAddress({ name: normalize(name), blockNumber: block.number, strict: true }).catch(
          (error: unknown) => {
            if (error instanceof ContractFunctionExecutionError) return null
            throw error
          }
        ),
      catch: failed(`resolving ${name}`)
    })
  }

  return {
    chainId: chain.id,
    blockNumber: String(block.number),
    timestamp: String(block.timestamp),
    names: options.names,
    calls: [...calls.values()],
    answers: [...answers.values()]
  } satisfies Recording
})
