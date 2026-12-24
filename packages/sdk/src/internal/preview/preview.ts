import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { hexToBigInt, isAddressEqual, namehash } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { clientOf, withReadClient } from "../ensforge/ensforge.ts"
import { knownContracts } from "../event/classify.ts"
import { decodeLogs } from "../event/decode.ts"
import { get as getName } from "../name/get.ts"
import { latestClient } from "../plan/latestClient.ts"
import { get as getRecords } from "../records/get.ts"
import { get as getPrimaryName } from "../reverse/get.ts"
import { namesOf } from "../role/table.ts"
import * as Reader from "../rpc/reader.ts"
import { getFuses } from "../wrapper/getFuses.ts"
import { explain } from "../write/explain.ts"
import {
  approvedTokensOf,
  delegateChanges,
  delegatesOf,
  operatorChanges,
  operatorsOf,
  tokenApprovalChange
} from "./approvals.ts"
import { nameChanges, primaryNameChange, type Snapshot } from "./changes.ts"
import { type Footprint, footprint as footprintOf, isEmpty, selectionOf, toRecordsSelection } from "./events.ts"
import { forkClient } from "./forkClient.ts"
import { afterPlan, current } from "./simulation.ts"

const concurrency = { concurrency: "unbounded" } as const

const snapshot = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  name: string,
  footprint: Footprint
): Effect.fn.Return<Omit<Snapshot, "fuses">, EnsforgeError.EnsforgeError> {
  const selection = selectionOf(footprint, namehash(name))

  return yield* Effect.all({
    state: getName(ens, { name }),
    records: isEmpty(selection)
      ? Effect.succeed(null)
      : getRecords(ens, { name, ...toRecordsSelection(selection) })
  }, concurrency)
})

// Fuses are read on both sides when the name is wrapped on either, so wrapping and unwrapping show too.
const withFuses = (ens: Ensforge.Ensforge, name: string, read: Omit<Snapshot, "fuses">, wrapped: boolean) =>
  wrapped
    ? Effect.map(getFuses(ens, { name }), (data): Snapshot => ({ ...read, fuses: data?.burned ?? [] }))
    : Effect.succeed<Snapshot>({ ...read, fuses: null })

/**
 * `Plan.preview`: simulates the plan, then reads the names and addresses it touches before and after it, and compares
 * them.
 *
 * @internal
 */
export const preview = Effect.fn("Plan.preview")(function*(
  ens: Ensforge.Ensforge,
  options: Plan.preview.Parameters
): Effect.fn.Return<Plan.Preview, EnsforgeError.EnsforgeError> {
  const { plan } = options
  // As `Write.simulate`: the signer sends a routed plan's calls, whose `account` is the route's, such as an HCA.
  const account = options.account ?? ens.account ?? plan.account
  const context = { operation: "Plan.preview", chainId: plan.chainId, account, planId: plan.id }
  const client = yield* Effect.fromResult(clientOf(ens, plan.chainId))

  const now = yield* current(client, context)
  // A revert is explained as `Write.simulate` explains a plan's.
  const simulated = yield* afterPlan(client, now, plan, account, context).pipe(
    Effect.catch((error) =>
      Effect.fromResult(Result.flatMap(Reader.make(ens, {}, context), (reader) => Reader.on(reader, plan.chainId)))
        .pipe(
          Effect.flatMap((reader) => explain(error, plan, reader, { explainers: [], contractKind: undefined })),
          Effect.flatMap(Effect.fail)
        )
    )
  )
  const events = decodeLogs(knownContracts(ens.deployment), simulated.logs)
  const footprint = footprintOf(events)
  const approvedTokens = approvedTokensOf(simulated.logs)
  const delegates = delegatesOf(events)
  // The two states are the latest block's: a client's own `blockTag` would read the chain past both.
  const latest = latestClient(ens)
  const before = withReadClient(latest, plan.chainId, forkClient(client, now))
  const after = withReadClient(latest, plan.chainId, forkClient(client, simulated))
  const names = Arr.dedupe([...plan.touches?.names ?? [], ...footprint.names])
  const addresses = Arr.dedupeWith([...plan.touches?.addresses ?? [], ...footprint.addresses], isAddressEqual)

  const byName = yield* Effect.forEach(names, (name) =>
    Effect.gen(function*() {
      const reads = yield* Effect.all(
        [snapshot(before, name, footprint), snapshot(after, name, footprint)],
        concurrency
      )
      const wrapped = reads[0].state.wrapped || reads[1].state.wrapped
      const [was, is, tokenApproval, delegated] = yield* Effect.all([
        withFuses(before, name, reads[0], wrapped),
        withFuses(after, name, reads[1], wrapped),
        tokenApprovalChange(
          { before, after },
          plan.chainId,
          name,
          { before: reads[0].state, after: reads[1].state },
          approvedTokens,
          context
        ),
        delegateChanges({ before, after }, plan.chainId, name, delegates, context)
      ], concurrency)
      const node = namehash(name)
      const ownsResource = (change: Footprint["roles"][number]) =>
        [was.state, is.state].some((state) =>
          state.resource === change.resource && state.registry !== null &&
          isAddressEqual(state.registry, change.contract)
        )

      return [
        ...nameChanges(name, selectionOf(footprint, node), was, is),
        ...Arr.map(Arr.filter(footprint.roles, ownsResource), (change): Plan.Change => ({
          field: "roles",
          name,
          account: change.account,
          before: namesOf(change.before, "registry"),
          after: namesOf(change.after, "registry")
        })),
        ...tokenApproval,
        ...delegated,
        ...(footprint.cleared.some((cleared) => cleared === null || cleared === node)
          ? [{ field: "recordsCleared", name } as const]
          : [])
      ]
    }), concurrency)
  const byAddress = yield* Effect.forEach(addresses, (address) =>
    Effect.map(
      Effect.all([getPrimaryName(before, { address }), getPrimaryName(after, { address })], concurrency),
      ([was, is]) => primaryNameChange(address, was, is)
    ), concurrency)
  const operators = yield* operatorChanges(before, after, plan.chainId, operatorsOf(events), context)

  return {
    plan,
    blockNumber: hexToBigInt(now.base),
    changes: [...Arr.flatten(byName), ...Arr.flatten(byAddress), ...operators],
    offchain: Arr.filterMap(plan.steps, (step) =>
      step.offchain === undefined
        ? Result.failVoid
        : Result.succeed({
          step: step.id,
          description: step.description,
          url: step.offchain.url,
          data: step.offchain.message.data
        }))
  }
})
