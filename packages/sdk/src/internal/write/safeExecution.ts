import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Hex, type Log, toEventSelector } from "viem"
import { getBlockNumber, getLogs, getTransactionReceipt } from "viem/actions"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { findCause, isNamed } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Proposal, Safe } from "./safe.ts"

// Loaded only when the signer is a Safe: the rest of the write engine never needs it.
const executionEvents = Abis.safe.interfaces.safe.filter((item) => item.type === "event")

const executionSelectors = executionEvents.map((event) => toEventSelector(event))

const executionSuccess = toEventSelector(executionEvents.find((event) => event.name === "ExecutionSuccess")!)

// Providers cap `eth_getLogs` ranges; 10,000 blocks is within the common limits.
const logRange = BigInt(10_000)

/**
 * How a Safe executed a Safe transaction: the transaction that executed it, and whether its calls succeeded.
 *
 * @internal
 */
export interface Execution {
  readonly hash: Hex
  readonly success: boolean
}

/**
 * The execution of `safeTxHash` among a Safe's logs. Safe v1.4 indexes the hash in `ExecutionSuccess` and
 * `ExecutionFailure`; v1.3 logs it first in the data.
 *
 * @internal
 */
export const findExecution = (
  logs: ReadonlyArray<Pick<Log, "topics" | "data" | "transactionHash">>,
  safeTxHash: Hex
): Option.Option<Execution> => {
  const id = safeTxHash.toLowerCase()

  return Arr.findFirst(
    logs,
    ({ topics: [event, indexed], data, transactionHash }) =>
      event !== undefined && executionSelectors.includes(event) && transactionHash !== null
        && (indexed?.toLowerCase() === id || data.slice(0, 66).toLowerCase() === id)
        ? Option.some({ hash: transactionHash, success: event === executionSuccess })
        : Option.none()
  )
}

/**
 * Scans a Safe's logs for the execution of a proposal, from the proposal's block on: each run reads the blocks mined
 * since the last one, in ranges providers accept.
 *
 * @internal
 */
export const executionScanner = (
  client: Ensforge.ViemClient,
  safe: Safe,
  proposal: Proposal,
  context: EnsforgeError.Context
): Effect.Effect<Option.Option<Execution>, EnsforgeError.EnsforgeError> => {
  let from = proposal.fromBlock
  const rpc = <A>(f: () => Promise<A>) =>
    Effect.tryPromise({ try: f, catch: (error) => fromViem(error, { ...context, contract: safe.address }) })

  return Effect.gen(function*() {
    const latest = yield* rpc(() => getBlockNumber(client, { cacheTime: 0 }))
    while (from <= latest) {
      const to = latest < from + logRange ? latest : from + logRange - BigInt(1)
      const logs = yield* rpc(() =>
        getLogs(client, { address: safe.address, events: executionEvents, fromBlock: from, toBlock: to, strict: false })
      )
      const execution = findExecution(logs, proposal.safeTxHash)
      if (Option.isSome(execution)) return execution

      from = to + BigInt(1)
    }

    return Option.none()
  })
}

/**
 * The transaction that carried an execution, or `SafeExecutionFailed` when the Safe's calls failed.
 *
 * @internal
 */
export const settle = (
  safe: Safe,
  safeTxHash: Hex,
  execution: Execution,
  context: EnsforgeError.Context
): Effect.Effect<Hex, ChainError.ChainError> =>
  execution.success ? Effect.succeed(execution.hash) : Effect.fail(
    new ChainError.ChainError({
      reason: new ChainError.SafeExecutionFailed({ safe: safe.address, safeTxHash, hash: execution.hash }),
      ...context
    })
  )

/**
 * The receipt's transaction when `hash` is a mined transaction, as a wallet that runs a Safe through a module
 * (ERC-4337) answers; `undefined` while no node knows it, as for a `safeTxHash`.
 *
 * @internal
 */
export const minedAs = (
  client: Ensforge.ViemClient,
  hash: Hex,
  context: EnsforgeError.Context
): Effect.Effect<Hex | undefined, EnsforgeError.EnsforgeError> =>
  Effect.tryPromise({
    try: () =>
      getTransactionReceipt(client, { hash }).then(
        (receipt) => receipt.transactionHash,
        (error: unknown) => {
          if (findCause(error, (cause) => isNamed(cause, ["TransactionReceiptNotFoundError"])) !== undefined) {
            return undefined
          }

          throw error
        }
      ),
    catch: (error) => fromViem(error, context)
  })
