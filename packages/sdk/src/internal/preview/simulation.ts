import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Address, formatLog, type Hex as ViemHex, hexToBigInt, isHex, type Log, type RpcLog, toHex } from "viem"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { findCause, isNamed } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"
import { fromRevert } from "../errors/revert.ts"
import { waitBlocks } from "../plan/waitBlocks.ts"

/**
 * One block of an `eth_simulateV1` request, as the RPC takes it.
 *
 * @internal
 */
export interface BlockStateCall {
  readonly blockOverrides: { readonly number: ViemHex; readonly time: ViemHex }
  readonly calls: ReadonlyArray<Readonly<Record<string, unknown>>>
}

/**
 * A chain state `eth_simulateV1` reproduces: `blocks` simulated on top of block `base`, and the block after them,
 * `head`, that reads run in.
 *
 * @internal
 */
export interface Simulated {
  readonly base: ViemHex
  readonly blocks: ReadonlyArray<BlockStateCall>
  readonly head: {
    readonly number: bigint
    readonly time: bigint
    /** The head block as the node answered it, for `eth_getBlockByNumber`. */
    readonly block: unknown
  }
  /** The logs the blocks' calls emitted, in order. */
  readonly logs: ReadonlyArray<Log>
}

const Hex = Schema.String.pipe(Schema.refine((s): s is ViemHex => isHex(s), { expected: "hex data" }))

/**
 * The blocks `eth_simulateV1` answers, as far as ensforge reads them.
 *
 * @internal
 */
export const SimulatedBlocks = Schema.Array(Schema.Struct({
  number: Hex,
  timestamp: Hex,
  calls: Schema.Array(Schema.Struct({
    status: Hex,
    returnData: Hex,
    logs: Schema.optional(Schema.Array(Schema.Unknown)),
    // Some nodes, such as anvil, put a revert's data here and answer empty `returnData`.
    error: Schema.optional(Schema.Struct({ message: Schema.optional(Schema.String), data: Schema.optional(Hex) }))
  }))
}))

type SimulatedBlocks = typeof SimulatedBlocks.Type

const unsupported = (detail: string, context: EnsforgeError.Context, cause?: unknown) =>
  new ChainError.ChainError({ reason: new ChainError.SimulationUnsupported({ detail, cause }), ...context })

// A node without the method answers "method not found" (-32601) or "not supported" (-32004), as viem names them.
const lacksMethod = (error: unknown): boolean =>
  findCause(error, (cause) => isNamed(cause, ["MethodNotFoundRpcError", "MethodNotSupportedRpcError"])) !== undefined

/**
 * Sends `eth_simulateV1` and decodes the blocks it answers, raw blocks beside the decoded ones.
 *
 * @internal
 */
export const simulateV1 = (
  client: Ensforge.ViemClient,
  blocks: ReadonlyArray<BlockStateCall | Record<string, never>>,
  base: ViemHex | "latest",
  context: EnsforgeError.Context
): Effect.Effect<
  { readonly decoded: SimulatedBlocks; readonly raw: ReadonlyArray<unknown> },
  EnsforgeError.EnsforgeError
> =>
  Effect.tryPromise({
    try: () =>
      client.request({
        method: "eth_simulateV1" as never,
        params: [{ blockStateCalls: blocks, validation: false }, base] as never
      }) as Promise<unknown>,
    catch: (error) =>
      lacksMethod(error)
        ? unsupported("the RPC does not support `eth_simulateV1`", context, error)
        : fromViem(error, context)
  }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknownEffect(SimulatedBlocks)(raw).pipe(
        Effect.mapError((cause) =>
          unsupported("the RPC answered `eth_simulateV1` in an unknown shape", context, cause)
        ),
        Effect.map((decoded) => ({ decoded, raw: raw as ReadonlyArray<unknown> }))
      )
    )
  )

/**
 * The chain as it is now: no blocks simulated, reads in the block after the latest.
 *
 * @internal
 */
export const current = Effect.fnUntraced(function*(client: Ensforge.ViemClient, context: EnsforgeError.Context) {
  const { decoded, raw } = yield* simulateV1(client, [{}], "latest", context)
  const [block] = decoded
  if (block === undefined) return yield* unsupported("the RPC answered `eth_simulateV1` without a block", context)

  const number = hexToBigInt(block.number)

  return {
    base: toHex(number - BigInt(1)),
    blocks: [],
    head: { number, time: hexToBigInt(block.timestamp), block: raw[0] },
    logs: []
  } satisfies Simulated
})

/**
 * The chain after the plan's steps: each step's calls in order, a new block at each wait, timed that long after the
 * block before, so a registration runs after its commitment has aged. Off-chain steps have no calls and change
 * nothing here. Fails with the first call that reverts, and with `SimulationUnsupported` when the node ignores the
 * block times asked for.
 *
 * @internal
 */
export const afterPlan = Effect.fnUntraced(function*(
  client: Ensforge.ViemClient,
  now: Simulated,
  plan: Plan.Plan,
  account: Address | undefined,
  context: EnsforgeError.Context
): Effect.fn.Return<Simulated, EnsforgeError.EnsforgeError> {
  const one = BigInt(1)
  const segments = waitBlocks(plan.steps, now.head.time - one)
  const blocks = segments.map(({ steps: segment, time }, index) => {
    const calls = Arr.flatMap(segment, (step) => step.calls.map((call) => ({ step: step.id, call })))

    return {
      calls,
      block: {
        blockOverrides: { number: toHex(now.head.number + BigInt(index)), time: toHex(time) },
        calls: calls.map(({ call }) => ({
          ...(account === undefined ? {} : { from: account }),
          to: call.to,
          data: call.data,
          value: toHex(call.value)
        }))
      } satisfies BlockStateCall
    }
  })
  const head = {
    number: now.head.number + BigInt(blocks.length),
    time: (segments.at(-1)?.time ?? now.head.time - one) + one
  }
  const headBlock: BlockStateCall = {
    blockOverrides: { number: toHex(head.number), time: toHex(head.time) },
    calls: []
  }

  const { decoded, raw } = yield* simulateV1(
    client,
    [...blocks.map(({ block }) => block), headBlock],
    now.base,
    context
  )
  const timed = blocks.every((block, index) => decoded[index]?.timestamp === block.block.blockOverrides.time)
  if (!timed) return yield* unsupported("the RPC ignores the block times of `eth_simulateV1`", context)

  for (const [index, { calls }] of blocks.entries()) {
    for (const [position, { call, step }] of calls.entries()) {
      const result = decoded[index]?.calls[position]
      if (result === undefined || result.status !== "0x0") continue

      return yield* Effect.fail(
        fromRevert({ data: result.error?.data ?? result.returnData }, { contract: call.to, cause: result.error }, {
          ...context,
          contract: call.to,
          step
        })
      )
    }
  }

  return {
    base: now.base,
    blocks: Arr.map(blocks, ({ block }) => block),
    head: { ...head, block: raw.at(-1) },
    logs: Arr.flatMap(
      decoded,
      (block) => Arr.flatMap(block.calls, (call) => (call.logs ?? []).map((log) => formatLog(log as RpcLog)))
    )
  }
})
