import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Ensforge, Event, Name, Registration, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import {
  type Address,
  bytesToHex,
  createClient,
  custom,
  encodeFunctionData,
  http,
  labelhash,
  namehash,
  type TransactionReceipt,
  zeroAddress
} from "viem"
import { packetToBytes } from "viem/ens"

import { passingWaits, registrant } from "../registration/registration.test-utils.ts"
import { mainnetClient } from "./reads.test-utils.ts"

// The devnet's cached state keeps no logs of the setup, so each test writes the history it reads.
const summary = (events: ReadonlyArray<Event.Event>) =>
  events.map((event) => [event.type, event.action, event.event, event.protocol, event.name])

const blocksOf = (receipts: ReadonlyArray<TransactionReceipt>) => receipts.map((receipt) => receipt.blockNumber)

DevnetTest.layer(Mainnet, { isolate: true })("Event reads on the Mainnet devnet", (it) => {
  it.effect("reads an ENSv1 name's record, resolver and transfer events in chain order, filtered by type", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")
      const resolver = factAddress(fixture.facts, "resolver")
      const v1 = DevnetClient.deployment(l1).v1!.contracts
      const node = namehash(fixture.name)
      const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n

      const writes = [
        yield* l1.send({
          account: Accounts.alice,
          to: resolver,
          data: encodeFunctionData({
            abi: Abis.v1.publicResolver,
            functionName: "setText",
            args: [node, "url", "https://history.example"]
          })
        }),
        yield* l1.send({
          account: Accounts.alice,
          to: v1.registry,
          data: encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setResolver", args: [node, resolver] })
        }),
        yield* l1.send({
          account: Accounts.alice,
          to: v1.baseRegistrar,
          data: encodeFunctionData({
            abi: Abis.v1.baseRegistrar,
            functionName: "transferFrom",
            args: [Accounts.alice.address, Accounts.bob.address, BigInt(labelhash("records-v1"))]
          })
        })
      ]
      const receipts = writes.map((write) => write.receipt)
      const [events, filtered, decoded] = yield* Effect.all([
        Event.get({ name: fixture.name, fromBlock }),
        Event.get({ name: fixture.name, fromBlock, types: ["record", "transfer"] }),
        Event.decode({ receipts })
      ]).pipe(Effect.provide(layer))

      assert.deepStrictEqual(summary(events), [
        ["record", "record_changed", "TextChanged", "v1", fixture.name],
        ["resolver", "resolver_changed", "NewResolver", "v1", fixture.name],
        ["transfer", "token_transferred", "Transfer", "v1", fixture.name]
      ])
      assert.deepStrictEqual(events.map((event) => event.blockNumber), blocksOf(receipts))
      assert.strictEqual(events[0]?.args["value"], "https://history.example")
      assert.deepStrictEqual(filtered, [events[0], events[2]])
      // `decode` reads the same logs without knowing the name they are about.
      assert.deepStrictEqual(decoded, events.map((event) => ({ ...event, name: null })))
    }))

  it.effect("reads a wrapped name's transfers and the approvals on its resolver, and no other name's", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const wrapped = yield* l1.fixtures.byId("v1.wrapped.sub.unwrapped-parent")
      const other = yield* l1.fixtures.byId("v1.wrapped.sub")
      const recorded = yield* l1.fixtures.byId("records.v1")
      const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n
      const transfer = (name: string) =>
        l1.send({
          account: Accounts.bob,
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "safeTransferFrom",
            args: [Accounts.bob.address, Accounts.carol.address, BigInt(namehash(name)), 1n, "0x"]
          })
        })

      yield* transfer(other.name)
      const { receipt } = yield* transfer(wrapped.name)
      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(recorded.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "approve",
          args: [namehash(recorded.name), Accounts.bob.address, true]
        })
      })
      const [transfers, approvals] = yield* Effect.all([
        Event.get({ name: wrapped.name, fromBlock }),
        Event.get({ name: recorded.name, fromBlock })
      ]).pipe(Effect.provide(layer))
      // Past 5,000 blocks only the transfers of the current holder are scanned.
      yield* l1.use((client) => client.mine({ blocks: 5_001 }))
      const long = yield* Event.get({ name: wrapped.name, fromBlock }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(summary(transfers), [
        ["transfer", "token_transferred", "TransferSingle", "v1", wrapped.name]
      ])
      assert.strictEqual(transfers[0]?.transactionHash, receipt.transactionHash)
      assert.deepStrictEqual(long, transfers)
      assert.deepStrictEqual(summary(approvals), [
        ["permission", "permission_changed", "Approved", "v1", recorded.name]
      ])
    }))

  it.effect("keeps the record events of a resolver the ENSv1 name had in the range, after it is cleared", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")
      const resolver = factAddress(fixture.facts, "resolver")
      const v1 = DevnetClient.deployment(l1).v1!.contracts
      const node = namehash(fixture.name)
      const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n
      const setResolver = (to: Address) =>
        l1.send({
          account: Accounts.alice,
          to: v1.registry,
          data: encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setResolver", args: [node, to] })
        })

      yield* setResolver(resolver)
      yield* l1.send({
        account: Accounts.alice,
        to: resolver,
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [node, "url", "https://history.example"]
        })
      })
      yield* setResolver(zeroAddress)
      const events = yield* Event.get({ name: fixture.name, fromBlock }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(summary(events), [
        ["resolver", "resolver_changed", "NewResolver", "v1", fixture.name],
        ["record", "record_changed", "TextChanged", "v1", fixture.name],
        ["resolver", "resolver_changed", "NewResolver", "v1", fixture.name]
      ])
    }))

  it.effect(
    "reads an ENSv2 name's events across a token regeneration, as ENSv2 events",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixture = yield* l1.fixtures.byId("records.v2")
        const resolver = factAddress(fixture.facts, "resolver")
        const registry = DevnetClient.deployment(l1).v2!.contracts.ethRegistry
        const before = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))
        const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n
        const setResolver = (tokenId: bigint) =>
          l1.send({
            account: Accounts.bob,
            to: registry,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "setResolver",
              args: [tokenId, resolver]
            })
          })

        yield* setResolver(before.tokenId!)
        // A role in the regeneration set burns the token and mints it under a new id.
        yield* l1.send({
          account: Accounts.bob,
          to: registry,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "grantRoles",
            args: [before.tokenId!, Roles.registry.setSubregistry, Accounts.carol.address]
          })
        })
        const after = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))
        yield* setResolver(after.tokenId!)
        yield* l1.send({
          account: Accounts.bob,
          to: resolver,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedResolver,
            functionName: "setText",
            args: [bytesToHex(packetToBytes(fixture.name)), "url", "https://v2.example"]
          })
        })
        const events = yield* Event.get({ name: fixture.name, fromBlock }).pipe(Effect.provide(layer))

        assert.notStrictEqual(after.tokenId, before.tokenId)
        assert.deepStrictEqual(
          events.filter((event) => event.type !== "permission").map((event) => [event.event, event.protocol]),
          [
            ["ResolverUpdated", "v2"],
            // Regeneration burns the old token and mints the new one.
            ["TransferSingle", "v2"],
            ["TokenRegenerated", "v2"],
            ["TransferSingle", "v2"],
            ["ResolverUpdated", "v2"],
            ["TextUpdated", "v2"]
          ]
        )
        assert.isTrue(events.some((event) => event.event === "EACRolesChanged"))
        assert.isTrue(events.every((event) => event.name === fixture.name))
      }),
    { meta: { cases: ["W24"] } }
  )

  it.effect("reads an ENSv2 name's registration, renewal and transfer history as ensforge wrote it", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const name = "history-v2.eth"
      const duration = Registration.years(1)
      const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n
      const history = Event.get({ name, fromBlock, types: ["registration", "renewal", "expiry", "transfer"] })

      const events = yield* Effect.gen(function*() {
        yield* passingWaits((onStep) => Write.send(Registration.register({ names: name, duration }), { onStep }))
        yield* Write.send(Registration.renew({ names: name, duration }))
        yield* Write.send(Name.transfer({ name, to: Accounts.bob.address }))

        return yield* history
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(events.map((event) => [event.type, event.action, event.event, event.protocol]), [
        ["registration", "registration_granted", "LabelRegistered", "v2"],
        ["transfer", "token_transferred", "TransferSingle", "v2"],
        ["registration", "registration_granted", "NameRegistered", "v2"],
        ["expiry", "expiry_changed", "ExpiryUpdated", "v2"],
        ["renewal", "registration_renewed", "NameRenewed", "v2"],
        ["transfer", "token_transferred", "TransferSingle", "v2"]
      ])
      assert.isTrue(events.every((event) => event.name === name))
    }))

  it.effect("reads an ENSv1 name's renewal through the ENSv2 renewer, with the reservation and the payment", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const { name } = yield* l1.fixtures.byId("v1.unwrapped.grace")
      const fromBlock = (yield* l1.use((client) => client.getBlockNumber())) + 1n

      const [result, events] = yield* Effect.gen(function*() {
        const renewal = yield* Write.send(Registration.renew({ names: name, duration: Registration.years(1) }))

        return [renewal, yield* Event.get({ name, fromBlock })] as const
      }).pipe(Effect.provide(layer))

      // The renewer extends the name's ENSv2 reservation, then renews it on ENSv1 through the registrar and a
      // controller, and records the payment in its own event.
      assert.deepStrictEqual(summary(events), [
        ["expiry", "expiry_changed", "ExpiryUpdated", "v2", name],
        ["renewal", "registration_renewed", "NameRenewed", "v1", name],
        ["renewal", "registration_renewed", "NameRenewed", "v2", name],
        ["renewal", "registration_renewed", "NameRenewed", "v1", name],
        ["renewal", "registration_renewed", "NameRenewed", "v1", name]
      ])
      assert.strictEqual(events[2]?.args["amount"], result.value.paid)
    }))

  it.effect("splits ranges the provider rejects, and fails with LogRangeTooLarge at the request budget", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")
      const node = namehash(fixture.name)
      const devnet = createClient({ chain: l1.chain, transport: http(l1.rpcUrl) })
      // A provider that serves logs over at most 4 blocks at a time.
      const limited = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: custom({
            request: (request: { readonly method: string; readonly params?: unknown }) => {
              const [filter] = (request.params ?? []) as ReadonlyArray<{ fromBlock: string; toBlock: string }>
              if (request.method === "eth_getLogs" && BigInt(filter!.toBlock) - BigInt(filter!.fromBlock) >= 4n) {
                return Promise.reject(new Error("query exceeds the maximum block range of 4"))
              }

              return devnet.request(request as never)
            }
          }, { retryCount: 0 })
        },
        deployment: DevnetClient.deployment(l1),
        publicRpc: false
      })
      const head = yield* l1.use((client) => client.getBlockNumber())
      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [node, "url", "https://split.example"]
        })
      })
      const fromBlock = head - 40n

      const [expected, split, error] = yield* Effect.all([
        Event.get({ name: fixture.name, fromBlock }).pipe(Effect.provide(layer)),
        Event.get({ name: fixture.name, fromBlock }).pipe(Effect.provide(limited)),
        Effect.flip(Event.get({ name: fixture.name, fromBlock, maxRequests: 5 })).pipe(Effect.provide(limited))
      ])

      assert.deepStrictEqual(split, expected)
      assert.deepStrictEqual(summary(split).at(-1), ["record", "record_changed", "TextChanged", "v1", fixture.name])
      assert.deepStrictEqual([error._tag, error.reason._tag], ["ChainError", "LogRangeTooLarge"])
      assert.isFalse(error.isRetryable)
    }))

  it.effect("watches a record change written after the watch starts", () =>
    Effect.gen(function*() {
      const { l1 } = yield* mainnetClient
      const fixture = yield* l1.fixtures.byId("records.v1")
      const polls = yield* Queue.unbounded<void>()
      const layer = Ensforge.layer({
        chain: l1.chain,
        transports: {
          [l1.chainId]: http(l1.rpcUrl, {
            onFetchRequest: (_, init) => {
              if (String(init.body).includes("eth_blockNumber")) Queue.offerUnsafe(polls, undefined)
            }
          })
        },
        deployment: DevnetClient.deployment(l1),
        publicRpc: false
      })
      const watched = yield* Queue.unbounded<Event.Event>()

      yield* Event.watch({ name: fixture.name, pollingInterval: "50 millis" }).pipe(
        Stream.runForEach((event) => Queue.offer(watched, event)),
        Effect.provide(layer),
        Effect.forkChild
      )
      // The second poll starts once the first has marked the block the watch starts at.
      yield* Queue.take(polls)
      yield* Queue.take(polls)
      const { receipt } = yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver") as Address,
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [namehash(fixture.name), "url", "https://watched.example"]
        })
      })
      const event = yield* Queue.take(watched)

      assert.deepStrictEqual(summary([event]), [["record", "record_changed", "TextChanged", "v1", fixture.name]])
      assert.strictEqual(event.blockNumber, receipt.blockNumber)
      assert.strictEqual(event.transactionHash, receipt.transactionHash)
      assert.strictEqual(event.args["value"], "https://watched.example")
    }))
})
