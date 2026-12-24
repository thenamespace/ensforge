import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import type { Hex, ReplacementReason, TransactionReceipt } from "viem"
import {
  estimateGas,
  getBlockNumber,
  getCallsStatus,
  getCapabilities,
  sendCalls,
  sendTransaction,
  waitForTransactionReceipt
} from "viem/actions"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"
import { field, findCause, isNamed } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Proposal, Safe } from "./safe.ts"
import type { Execution } from "./safeExecution.ts"
import type { Signer } from "./signer.ts"
import { withHeadroom } from "./simulate.ts"

/**
 * Where a step's transactions go: the chain's read client, the signer, and the context their errors carry.
 *
 * @internal
 */
export interface Transport {
  readonly client: Ensforge.ViemClient
  readonly signer: Signer
  readonly chainId: number
  readonly context: EnsforgeError.Context
  /** How long to wait for a receipt or a bundle, in milliseconds. */
  readonly timeout?: number | undefined
  /** The Safe the signer is, and how long to wait for its owners to execute each Safe transaction, in milliseconds. */
  readonly safe?: { readonly account: Safe; readonly timeout: number } | undefined
}

// `f` gets a signal that aborts when the send is interrupted: viem's own pollers stop only on it.
const tryRpc = <A>(
  transport: Pick<Transport, "context">,
  f: (signal: AbortSignal) => Promise<A>,
  extra?: EnsforgeError.Context
) => Effect.tryPromise({ try: f, catch: (error) => fromViem(error, { ...transport.context, ...extra }) })

/**
 * Asks the wallet, and records its answer even when the send is interrupted while the prompt is open: nothing closes
 * the prompt, so the user may still approve it, and an unrecorded transaction would be sent again on resume.
 *
 * @internal
 */
export const prompt = <A, E>(
  request: Effect.Effect<A, E>,
  record: (answer: A) => Effect.Effect<void>
): Effect.Effect<A, E> =>
  Effect.flatMap(Effect.forkDetach(Effect.tap(request, record), { startImmediately: true }), Fiber.join)

/**
 * What the wallet does with EIP-5792 bundles on the chain: send them atomically without asking to upgrade the
 * account first (`atomic.status` `"supported"`, not `"ready"`), and pay through an ERC-7677 paymaster. A wallet
 * without EIP-5792 rejects the request, and does neither.
 *
 * @internal
 */
export const capabilitiesOf = (
  transport: Transport
): Effect.Effect<{ readonly atomic: boolean; readonly paymaster: boolean }> =>
  Effect.tryPromise(() =>
    getCapabilities(transport.signer.wallet, { account: transport.signer.account, chainId: transport.chainId })
  ).pipe(
    // viem reads the chain's entry out of the wallet's answer: a wallet that lists other chains only gives none.
    Effect.map((capabilities) => {
      const chain: Partial<typeof capabilities> | undefined = capabilities

      return {
        atomic: chain?.atomic?.status === "supported",
        paymaster: chain?.paymasterService?.supported === true
      }
    }),
    Effect.orElseSucceed(() => ({ atomic: false, paymaster: false }))
  )

/**
 * Waits for the receipts of `hashes`, in order. A reverted one fails as `TransactionReverted`. viem follows a
 * transaction the wallet replaced to its replacement's receipt: a speed-up stands in for it, but a cancellation or
 * another call never ran the step, and fails as `TransactionReplaced` whatever its receipt says.
 *
 * @internal
 */
export const receiptsOf = Effect.fnUntraced(function*(
  transport: Pick<Transport, "client" | "context" | "timeout">,
  hashes: ReadonlyArray<Hex>,
  confirmations: number
): Effect.fn.Return<ReadonlyArray<TransactionReceipt>, EnsforgeError.EnsforgeError> {
  const receipts: Array<TransactionReceipt> = []
  for (const hash of hashes) {
    let replacedBy: ReplacementReason | undefined
    const receipt = yield* tryRpc(transport, (signal) =>
      waitForTransactionReceipt(transport.client, {
        hash,
        signal,
        confirmations: Math.max(1, confirmations),
        onReplaced: (replacement) => {
          replacedBy = replacement.reason
        },
        ...(transport.timeout === undefined ? {} : { timeout: transport.timeout })
      }))
    if (replacedBy === "cancelled" || replacedBy === "replaced") {
      return yield* new ChainError.ChainError({
        reason: new ChainError.TransactionReplaced({ hash, replacement: receipt.transactionHash, replacedBy }),
        ...transport.context
      })
    }
    if (receipt.status === "reverted") {
      return yield* new ChainError.ChainError({
        reason: new ChainError.TransactionReverted({ hash }),
        ...transport.context
      })
    }
    receipts.push(receipt)
  }

  return receipts
})

/**
 * Sends calls as one transaction each, in order, each after the previous one's receipt: a call may depend on the one
 * before (a payment after its approval), and wallets estimate gas against mined state. `onSent` sees the hashes
 * after each submission, to save them: a sped-up one under the hash that landed. From a Safe, the wallet answers with
 * a `safeTxHash`: `onProposed` sees it, and the call's hash is the transaction that executed it.
 *
 * @internal
 */
export const sendSequential = Effect.fnUntraced(function*(
  transport: Transport,
  calls: ReadonlyArray<Plan.Call>,
  gas: bigint | undefined,
  onSent: (hashes: ReadonlyArray<Hex>) => Effect.Effect<void>,
  onProposed: (proposal: Proposal) => Effect.Effect<void> = () => Effect.void
): Effect.fn.Return<
  { readonly hashes: ReadonlyArray<Hex>; readonly receipts: ReadonlyArray<TransactionReceipt> },
  EnsforgeError.EnsforgeError
> {
  const { signer } = transport
  const hashes: Array<Hex> = []
  const receipts: Array<TransactionReceipt> = []
  for (const { to, data, value } of calls) {
    const last = hashes.at(-1)
    if (last !== undefined) {
      const confirmed = yield* receiptsOf(transport, [last], 1)
      receipts.push(...confirmed)
      const landed = confirmed.map((receipt) => receipt.transactionHash)
      hashes.splice(-1, 1, ...landed)
      // A speed-up landed under another hash, the one the node still knows. Saved before the next prompt, which the
      // user may reject.
      if (landed[0] !== last) yield* onSent([...hashes])
    }

    // A Safe's wallet sets the gas of the transaction that executes the call, whoever sends it: a limit means nothing.
    const limit = transport.safe !== undefined ? undefined : gas ?? withHeadroom(
      yield* tryRpc(transport, () => estimateGas(transport.client, { account: signer.address, to, data, value }), {
        contract: to
      })
    )
    // A Safe may execute before the wallet answers (a 1-of-1 Safe), so its logs are read from before the prompt.
    const fromBlock = yield* proposalBlock(transport)
    const request = tryRpc(
      transport,
      () =>
        sendTransaction(signer.wallet, {
          account: signer.account,
          chain: signer.wallet.chain ?? null,
          to,
          data,
          value,
          ...(limit === undefined ? {} : { gas: limit })
        }),
      { contract: to }
    )
    if (fromBlock === undefined) {
      hashes.push(yield* prompt(request, (hash) => onSent([...hashes, hash])))
    } else {
      const safeTxHash = yield* prompt(request, (hash) => onProposed({ safeTxHash: hash, fromBlock }))
      hashes.push(yield* executionOf(transport, { safeTxHash, fromBlock }))
      yield* onSent([...hashes])
    }
  }

  return { hashes, receipts }
})

/**
 * The transaction that executed a Safe transaction the wallet proposed. It follows the Safe's execution logs, and takes
 * the hash itself once a node knows it as a transaction, as from a wallet that runs the Safe through a module. Polls
 * every polling interval, up to the Safe's timeout: `ReceiptTimeout` with the `safeTxHash` after that.
 *
 * @internal
 */
export const executionOf = (
  transport: Transport,
  proposal: Proposal
): Effect.Effect<Hex, EnsforgeError.EnsforgeError> => {
  const { client, context, safe } = transport
  if (safe === undefined) return Effect.succeed(proposal.safeTxHash)

  const poll: Effect.Effect<Hex, EnsforgeError.EnsforgeError> = Effect.gen(function*() {
    const { executionScanner, minedAs, settle } = yield* Effect.promise(() => import("./safeExecution.ts"))
    const scan = executionScanner(client, safe.account, proposal, context)
    for (;;) {
      const mined = yield* minedAs(client, proposal.safeTxHash, context)
      if (mined !== undefined) return mined

      const execution = yield* scan
      if (Option.isSome(execution)) return yield* settle(safe.account, proposal.safeTxHash, execution.value, context)

      yield* Effect.sleep(Duration.millis(client.pollingInterval))
    }
  })

  return poll.pipe(Effect.timeoutOrElse({
    duration: Duration.millis(safe.timeout),
    orElse: () =>
      Effect.fail(
        new ChainError.ChainError({
          reason: new ChainError.ReceiptTimeout({
            safeTxHash: proposal.safeTxHash,
            detail: `the Safe's owners did not execute Safe transaction ${proposal.safeTxHash}`
          }),
          ...context
        })
      )
  }))
}

/**
 * The block a Safe's logs are read from for a proposal the wallet is about to make; `undefined` for other signers.
 *
 * @internal
 */
export const proposalBlock = (transport: Transport): Effect.Effect<bigint | undefined, EnsforgeError.EnsforgeError> =>
  transport.safe === undefined
    ? Effect.undefined
    : tryRpc(transport, () => getBlockNumber(transport.client, { cacheTime: 0 }))

/**
 * Sends calls as one EIP-5792 bundle (`wallet_sendCalls`), through an ERC-7677 paymaster when one is given: the
 * bundle's id. `atomic` asks the wallet to land every call or none (`atomicRequired`); a wallet without atomic
 * bundles refuses such a bundle, so it is set only for several calls on a wallet that sends them.
 *
 * @internal
 */
export const sendBundle = (
  transport: Transport,
  calls: ReadonlyArray<Plan.Call>,
  options: { readonly atomic: boolean; readonly paymaster: Write.Write.Paymaster | undefined }
): Effect.Effect<string, EnsforgeError.EnsforgeError> =>
  tryRpc(transport, () =>
    sendCalls(transport.signer.wallet, {
      account: transport.signer.account,
      chain: transport.signer.wallet.chain,
      calls: calls.map(({ to, data, value }) => ({ to, data, value })),
      forceAtomic: options.atomic,
      ...(options.paymaster === undefined ? {} : {
        capabilities: {
          paymasterService: {
            url: options.paymaster.url,
            ...(options.paymaster.context === undefined ? {} : { context: options.paymaster.context })
          }
        }
      })
    })).pipe(Effect.map(({ id }) => id))

// EIP-5792's "Unknown bundle id".
const isUnknownBundle = (error: unknown): boolean =>
  findCause(
    error,
    (cause) => isNamed(cause, ["UnknownBundleIdError"]) || field(cause, "code", Predicate.isNumber) === 5730
  ) !== undefined

/**
 * Follows a bundle until the wallet reports it final: its transactions, or `undefined` when it failed without any
 * (rejected, or unknown to the wallet: it can be sent again). A status read that fails otherwise says nothing about the
 * bundle, and is asked again. One the wallet reports partly landed (EIP-5792 status
 * 600) fails as `BundlePartiallyLanded` with the transactions that succeeded. Another that failed with transactions
 * fails as `TransactionReverted`, since a reverted ERC-4337 operation can land in a successful transaction. Polls every
 * polling interval, up to `timeout` (five minutes by default, since a bundle has no hash to check later):
 * `ReceiptTimeout` with the bundle id after that. A Safe's bundle, the `proposal` of a `safeTxHash`, is also followed
 * through the Safe's execution logs, up to the Safe's timeout.
 *
 * @internal
 */
export const followBundle = (
  transport: Transport,
  id: string,
  proposal?: Proposal | undefined
): Effect.Effect<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> => {
  const { safe } = transport
  const poll: Effect.Effect<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> = Effect.gen(function*() {
    const tracked = safe === undefined || proposal === undefined ? undefined : yield* Effect.map(
      Effect.promise(() => import("./safeExecution.ts")),
      ({ executionScanner, settle }) => ({
        scan: executionScanner(transport.client, safe.account, proposal, transport.context),
        settle: (execution: Execution) => settle(safe.account, proposal.safeTxHash, execution, transport.context)
      })
    )
    for (;;) {
      if (tracked !== undefined) {
        const executed = yield* tracked.scan
        if (Option.isSome(executed)) {
          return [yield* tracked.settle(executed.value)]
        }
      }

      const status = yield* Effect.tryPromise({
        try: () => getCallsStatus(transport.signer.wallet, { id }),
        catch: isUnknownBundle
      }).pipe(Effect.catch((unknown) => Effect.succeed(unknown ? "unknown" as const : undefined)))
      // A Safe's wallet may not know the bundle once its owners take over: its execution logs still tell.
      if (status === "unknown" && tracked === undefined) return undefined
      if (status === undefined || status === "unknown") {
        yield* Effect.sleep(Duration.millis(transport.client.pollingInterval))
        continue
      }

      const hashes = (status.receipts ?? []).map((receipt) => receipt.transactionHash)
      // Some wallets report success before the receipts exist.
      if (status.status === "success" && hashes.length > 0) return hashes
      if (status.status === "failure") {
        const landed = (status.receipts ?? []).filter((receipt) => receipt.status === "success")
        if (status.statusCode === 600 && landed.length > 0) {
          return yield* new ChainError.ChainError({
            reason: new ChainError.BundlePartiallyLanded({
              bundleId: id,
              hashes: landed.map((receipt) => receipt.transactionHash)
            }),
            ...transport.context
          })
        }

        const hash = hashes.at(-1)
        if (hash === undefined) return undefined

        return yield* new ChainError.ChainError({
          reason: new ChainError.TransactionReverted({ hash, detail: `bundle ${id} failed` }),
          ...transport.context
        })
      }

      yield* Effect.sleep(Duration.millis(transport.client.pollingInterval))
    }
  })

  return poll.pipe(
    Effect.timeoutOrElse({
      duration: Duration.millis(safe?.timeout ?? transport.timeout ?? 300_000),
      orElse: () =>
        Effect.fail(
          new ChainError.ChainError({
            reason: new ChainError.ReceiptTimeout({ bundleId: id, safeTxHash: proposal?.safeTxHash }),
            ...transport.context
          })
        )
    })
  )
}
