import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { Hex, ReplacementReason, TransactionReceipt } from "viem"
import {
  estimateGas,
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
import { fromViem } from "../errors/fromViem.ts"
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
}

const tryRpc = <A>(transport: Transport, f: () => Promise<A>, extra?: EnsforgeError.Context) =>
  Effect.tryPromise({ try: f, catch: (error) => fromViem(error, { ...transport.context, ...extra }) })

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
  transport: Transport,
  hashes: ReadonlyArray<Hex>,
  confirmations: number
): Effect.fn.Return<ReadonlyArray<TransactionReceipt>, EnsforgeError.EnsforgeError> {
  const receipts: Array<TransactionReceipt> = []
  for (const hash of hashes) {
    let replacedBy: ReplacementReason | undefined
    const receipt = yield* tryRpc(transport, () =>
      waitForTransactionReceipt(transport.client, {
        hash,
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
 * after each submission, to save them: a sped-up one under the hash that landed.
 *
 * @internal
 */
export const sendSequential = Effect.fnUntraced(function*(
  transport: Transport,
  calls: ReadonlyArray<Plan.Call>,
  gas: bigint | undefined,
  onSent: (hashes: ReadonlyArray<Hex>) => Effect.Effect<void>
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
      // A speed-up landed under another hash: `onSent` saves that one, the hash the node still knows.
      hashes.splice(-1, 1, ...confirmed.map((receipt) => receipt.transactionHash))
    }

    const limit = gas ?? withHeadroom(
      yield* tryRpc(transport, () => estimateGas(transport.client, { account: signer.address, to, data, value }), {
        contract: to
      })
    )
    hashes.push(
      yield* tryRpc(
        transport,
        () =>
          sendTransaction(signer.wallet, {
            account: signer.account,
            chain: signer.wallet.chain ?? null,
            to,
            data,
            value,
            gas: limit
          }),
        { contract: to }
      )
    )
    yield* onSent([...hashes])
  }

  return { hashes, receipts }
})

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

/**
 * Follows a bundle until the wallet reports it final: its transactions, or `undefined` when it failed without any
 * (rejected, or unknown to the wallet: it can be sent again). One the wallet reports partly landed (EIP-5792 status
 * 600) fails as `BundlePartiallyLanded` with the transactions that succeeded. Another that failed with transactions
 * fails as `TransactionReverted`, since a reverted ERC-4337 operation can land in a successful transaction. Polls every
 * polling interval, up to `timeout` (five minutes by default, since a bundle has no hash to check later):
 * `ReceiptTimeout` with the bundle id after that.
 *
 * @internal
 */
export const followBundle = (
  transport: Transport,
  id: string
): Effect.Effect<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> => {
  const poll: Effect.Effect<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> = Effect.gen(function*() {
    for (;;) {
      const status = yield* Effect.tryPromise(() => getCallsStatus(transport.signer.wallet, { id })).pipe(
        Effect.orElseSucceed(() => undefined)
      )
      if (status === undefined) return undefined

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
      duration: Duration.millis(transport.timeout ?? 300_000),
      orElse: () =>
        Effect.fail(
          new ChainError.ChainError({ reason: new ChainError.ReceiptTimeout({ bundleId: id }), ...transport.context })
        )
    })
  )
}
