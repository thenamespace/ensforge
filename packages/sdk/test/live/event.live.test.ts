import { assert, layer } from "@effect/vitest"
import { IndexerBigname, Plan } from "@ensforge/sdk"
import { Ensforge, Event, Records, Write } from "@ensforge/sdk/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { http } from "viem"
import { sepolia } from "viem/chains"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, register, rpcUrl, transports } from "./live.test-utils.ts"

const summary = (events: ReadonlyArray<Event.Event>) =>
  events.map((event) => [event.type, event.action, event.event, event.protocol, event.name])

layer(liveClient("event"), { excludeTestServices: true })("Event on Sepolia", (it) => {
  const name = `${label("event", "history")}.eth`

  it.effect("reads a fresh name's registration and record events in chain order, and decodes them from receipts", () =>
    Effect.gen(function*() {
      const registered = yield* register("event", { names: name })
      const fromBlock = registered.receipts[0]!.blockNumber
      const recorded = yield* Write.send(Records.set({ name, texts: { url: "https://events.live" } }))

      const events = yield* Event.get({ name, fromBlock, toBlock: recorded.receipts.at(-1)!.blockNumber })
      const records = yield* Event.get({ name, fromBlock, types: ["record"] })
      const decoded = yield* Event.decode({ receipts: recorded.receipts })

      // The registration's events, then the record change's.
      assert.deepStrictEqual(summary(events), [
        ["registration", "registration_granted", "LabelRegistered", "v2", name],
        ["resolver", "resolver_changed", "ResolverUpdated", "v2", name],
        ["permission", "permission_changed", "EACRolesChanged", "v2", name],
        ["transfer", "token_transferred", "TransferSingle", "v2", name],
        ["registration", "registration_granted", "NameRegistered", "v2", name],
        ["record", "resolver_record_linked", "Linked", "v2", name],
        ["record", "record_changed", "AddressUpdated", "v2", name],
        ["record", "record_changed", "TextUpdated", "v2", name]
      ])
      assert.deepStrictEqual(
        events.map((event) => event.blockNumber),
        Arr.sort(events.map((event) => event.blockNumber), Order.BigInt)
      )
      assert.deepStrictEqual(records, events.filter((event) => event.type === "record"))
      assert.strictEqual(records.at(-1)?.args["value"], "https://events.live")
      // `decode` reads the same logs without knowing the name they are about.
      assert.deepStrictEqual(
        decoded,
        events.filter((event) => recorded.hashes.includes(event.transactionHash)).map((event) => ({
          ...event,
          name: null
        }))
      )
    }))

  it.effect("watches a record change written after the watch starts", () =>
    Effect.gen(function*() {
      const polls = yield* Queue.unbounded<void>()
      const watching = Ensforge.layer({
        chain: sepolia,
        transports: {
          ...transports(),
          [sepolia.id]: http(rpcUrl("ENSFORGE_SEPOLIA_RPC_URL"), {
            onFetchRequest: (_, init) => {
              if (String(init.body).includes("eth_blockNumber")) Queue.offerUnsafe(polls, undefined)
            }
          })
        },
        account: accountOf("event"),
        indexer: IndexerBigname.make(),
        storage: Plan.memoryStorage(),
        publicRpc: false
      })
      const watched = yield* Queue.unbounded<Event.Event>()

      yield* Event.watch({ name, types: ["record"], pollingInterval: "2 seconds" }).pipe(
        Stream.runForEach((event) => Queue.offer(watched, event)),
        Effect.provide(watching),
        Effect.forkChild
      )
      // The second poll starts once the first has marked the block the watch starts at.
      yield* Queue.take(polls)
      yield* Queue.take(polls)
      const { hash } = yield* Write.send(Records.set({ name, texts: { url: "https://watched.live" } }))
      const event = yield* Queue.take(watched)

      assert.deepStrictEqual(summary([event]), [["record", "record_changed", "TextUpdated", "v2", name]])
      assert.strictEqual(event.transactionHash, hash)
      assert.strictEqual(event.args["value"], "https://watched.live")
    }))
})
