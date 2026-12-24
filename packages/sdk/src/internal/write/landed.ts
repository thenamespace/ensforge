import * as Effect from "effect/Effect"
import type { Hex } from "viem"
import { getTransaction } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { findCause, isNamed } from "../errors/foreign.ts"
import { fromViem } from "../errors/fromViem.ts"
import type { Proposal } from "./safe.ts"
import { executionOf, followBundle, type Transport } from "./transport.ts"

/**
 * Whether the chain knows transaction `hash`, mined or pending. Only the node's "not found" is a no: a read that fails
 * says nothing about the transaction, and taking it for a no would send its call twice.
 *
 * @internal
 */
export const isKnownTransaction = (
  client: Ensforge.ViemClient,
  hash: Hex,
  context: EnsforgeError.Context
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> =>
  Effect.tryPromise({
    try: () =>
      getTransaction(client, { hash }).then(
        () => true,
        (error: unknown) => {
          if (findCause(error, (cause) => isNamed(cause, ["TransactionNotFoundError"])) !== undefined) return false

          throw error
        }
      ),
    catch: (error) => fromViem(error, { ...context, functionName: "eth_getTransactionByHash" })
  })

/**
 * Whether the progress says step `id` was sent, at least in part.
 *
 * @internal
 */
export const isRecorded = (progress: Plan.Progress, id: string): boolean =>
  progress.submitted[id] !== undefined || progress.bundles[id] !== undefined
  || progress.references[id] !== undefined || progress.safeTransactions?.[id] !== undefined

/**
 * Whether a step's saved hashes are one per call, in the calls' order: not when a bundle, a route or a gateway took it.
 *
 * @internal
 */
export const isSentPerCall = (progress: Plan.Progress, step: Plan.Step): boolean =>
  progress.bundles[step.id] === undefined && progress.references[step.id] === undefined && step.offchain === undefined

/**
 * What a step sent before became: its transactions, or `undefined` when it has to be sent again.
 *
 * **Details**
 *
 * - A Safe transaction the owners had not executed is waited for again; `onProposed` sees it first.
 * - Of a step sent one transaction per call, the calls before the first vanished transaction stay sent.
 * - Hashes that vanished leave the step to the route's reference (`follow`) or the wallet's bundle, when it has one.
 *
 * @internal
 */
export const landedHashes = Effect.fnUntraced(function*(
  transport: Transport,
  progress: Plan.Progress,
  step: Plan.Step,
  options: {
    readonly onProposed: (proposal: Proposal) => Effect.Effect<void>
    readonly follow?:
      | ((reference: string) => Effect.Effect<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError>)
      | undefined
  }
): Effect.fn.Return<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> {
  const proposal = progress.safeTransactions?.[step.id]
  const bundle = progress.bundles[step.id]
  const submitted = progress.submitted[step.id]
  if (proposal !== undefined && bundle === undefined && transport.safe !== undefined) {
    yield* options.onProposed(proposal)

    return [...(submitted ?? []), yield* executionOf(transport, proposal)]
  }

  if (submitted !== undefined && (submitted.length > 0 || step.offchain !== undefined)) {
    const known: Array<Hex> = []
    for (const hash of submitted) {
      if (!(yield* isKnownTransaction(transport.client, hash, transport.context))) break
      known.push(hash)
    }
    if (known.length === submitted.length || (known.length > 0 && isSentPerCall(progress, step))) return known
  }

  const reference = progress.references[step.id]
  if (reference !== undefined && options.follow !== undefined) return yield* options.follow(reference)

  return bundle === undefined ? undefined : yield* followBundle(transport, bundle, proposal)
})
