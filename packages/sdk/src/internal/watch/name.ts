import * as Arr from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Schedule from "effect/Schedule"
import * as Stream from "effect/Stream"
import { type Address, pad } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Event from "../../Event.ts"
import type * as Name from "../../Name.ts"
import type * as Records from "../../Records.ts"
import { knownContracts } from "../event/classify.ts"
import { decodeLogs } from "../event/decode.ts"
import { defaultMaxRequests, history } from "../event/get.ts"
import { type BlockRange, makeScanner, scanLogs } from "../event/scan.ts"
import { topics } from "../event/sources.ts"
import * as names from "../name/get.ts"
import { parts as toParts } from "../name/parts.ts"
import * as records from "../records/get.ts"
import * as primaryNames from "../reverse/get.ts"
import * as Reader from "../rpc/reader.ts"
import { type Head, heads, reorganized } from "./heads.ts"

// What a watch emits, as of one block.
interface Snapshot {
  readonly state: Name.State
  readonly records: Records.Records | null
  readonly primaryName: boolean | null
}

const reverseClaimed = topics("ReverseClaimed")
const nameForAddrChanged = topics("NameForAddrChanged")

/**
 * A name's state as blocks arrive: the state at the head when the stream starts, then one change per new head that
 * changed it. Each head's ENS events say what to read again: the state for registry, registrar, wrapper and permission
 * events, or when the head passes the expiry or the end of the grace period; the records for record events and
 * resolver changes; the primary name for owner changes, record events and the owner's reverse records. A reorganized
 * chain reads everything again. Heads come one at a time, from a subscription on socket transports and from polling
 * otherwise.
 *
 * With `onPollError`, a failed head is reported to it and the stream starts again after the interval, from the last
 * head it read; without it, the first failure ends the stream. An invalid name always ends it, before any request.
 *
 * @internal
 */
export const changes = (
  ens: Ensforge.Ensforge,
  options: Name.watch.Parameters<Records.Selection> & {
    readonly pollingInterval?: Duration.Input | undefined
    readonly onPollError?: ((error: EnsforgeError.EnsforgeError) => Effect.Effect<void>) | undefined
  }
): Stream.Stream<Name.Change<Records.Selection>, EnsforgeError.EnsforgeError> =>
  Stream.unwrap(Effect.gen(function*() {
    const context = { operation: "Name.watch", ensName: options.name }
    const parts = yield* Effect.fromResult(toParts(options.name, context))
    const reader = yield* Effect.fromResult(Reader.make(ens, {}, context))
    const interval = options.pollingInterval ?? Duration.millis(reader.client.pollingInterval)
    const known = knownContracts(ens.deployment)
    const { name } = parts
    const selection = options.records
    const watchesPrimaryName = options.primaryName === true
    // Kept outside the stream, so a restarted stream reads on from the last head it read.
    let last: { readonly head: Head; readonly snapshot: Snapshot } | undefined

    const readState = (head: Head) => names.get(ens, { name, blockNumber: head.number })
    const readRecords = (head: Head) =>
      selection === undefined
        ? Effect.succeed(null)
        : records.get(ens, { ...selection, name, blockNumber: head.number }) as Effect.Effect<
          Records.Records,
          EnsforgeError.EnsforgeError
        >
    const readPrimaryName = (head: Head, owner: Address | null) =>
      !watchesPrimaryName || owner === null
        ? Effect.succeed(null)
        : Effect.map(primaryNames.get(ens, { address: owner, blockNumber: head.number }), (found) => found === name)
    const readAll = Effect.fnUntraced(function*(head: Head) {
      const state = yield* readState(head)
      const [records, primaryName] = yield* Effect.all([readRecords(head), readPrimaryName(head, state.owner)], {
        concurrency: "unbounded"
      })

      return { state, records, primaryName }
    })

    // The owner's primary name changes through the reverse registrars, whose events name the account, not the name.
    const reverseEvents = (owner: Address | null, range: BlockRange) => {
      const v1 = ens.deployment.v1?.contracts
      if (!watchesPrimaryName || owner === null || v1 === undefined) return Effect.succeed([])

      const account = pad(owner, { size: 32 }).toLowerCase() as Address
      const queries = [
        { address: [v1.reverseRegistrar], topics: [reverseClaimed, account] },
        { address: [v1.defaultReverseRegistrar], topics: [nameForAddrChanged, account] }
      ]

      return Effect.map(
        scanLogs(makeScanner(reader, defaultMaxRequests), queries, range),
        (logs) => decodeLogs(known, logs)
      )
    }

    const step = Effect.fnUntraced(function*(
      head: Head
    ): Effect.fn.Return<Array<Name.Change<Records.Selection>>, EnsforgeError.EnsforgeError> {
      const previous = last
      if (previous === undefined) {
        const snapshot = yield* readAll(head)
        last = { head, snapshot }

        return [{ name, blockNumber: head.number, changed: [], events: [], ...snapshot }]
      }

      let events: ReadonlyArray<Event.Event> = []
      let next: Snapshot
      if (yield* reorganized(reader, previous.head, head)) {
        next = yield* readAll(head)
      } else {
        const range = { fromBlock: previous.head.number + BigInt(1), toBlock: head.number }
        const before = previous.snapshot
        const [own, reverse] = yield* Effect.all([
          history(ens, parts, range, { context }),
          reverseEvents(before.state.owner, range)
        ], { concurrency: "unbounded" })
        events = [...own, ...reverse]

        const recordEvents = Arr.some(own, (event) => event.type === "record")
        // The status follows the block's time: passing the expiry or the grace period's end changes it without an
        // event.
        const expires = Arr.some(
          [before.state.expiry, before.state.gracePeriodEnd],
          (at) => at !== null && previous.head.timestamp <= at && at <= head.timestamp
        )
        const state = Arr.some(own, (event) => event.type !== "record") || expires
          ? yield* readState(head)
          : before.state
        const resolverMoved = state.resolver !== before.state.resolver ||
          state.inheritedResolver !== before.state.inheritedResolver
        const [records, primaryName] = yield* Effect.all([
          recordEvents || resolverMoved ? readRecords(head) : Effect.succeed(before.records),
          state.owner !== before.state.owner || recordEvents || resolverMoved || reverse.length > 0
            ? readPrimaryName(head, state.owner)
            : Effect.succeed(before.primaryName)
        ], { concurrency: "unbounded" })
        next = { state, records, primaryName }
      }
      last = { head, snapshot: next }

      const before = previous.snapshot
      const changed: Array<Name.Change.Field> = [
        ...Arr.filter(
          Object.keys(next.state) as Array<keyof Name.State>,
          (field) => !Equal.equals(before.state[field], next.state[field])
        ),
        ...(Equal.equals(before.records, next.records) ? [] : ["records" as const]),
        ...(before.primaryName === next.primaryName ? [] : ["primaryName" as const]),
        ...(Arr.some(events, (event) => event.type === "permission") ? ["permissions" as const] : [])
      ]

      return changed.length === 0 ? [] : [{ name, blockNumber: head.number, changed, events, ...next }]
    })

    const watched = heads(reader, interval).pipe(Stream.mapEffect(step), Stream.flattenIterable)
    const { onPollError } = options

    return onPollError === undefined
      ? watched
      : watched.pipe(Stream.tapError(onPollError), Stream.retry(Schedule.spaced(interval)))
  }))
