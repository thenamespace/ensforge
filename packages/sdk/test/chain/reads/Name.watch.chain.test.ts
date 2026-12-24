import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Ensforge, Name } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { texts } from "@ensforge/testing/internal/fixtures/values"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"
import { bytesToHex, encodeFunctionData, http, labelhash, namehash, type Transport, webSocket } from "viem"
import { packetToBytes } from "viem/ens"

// Starts watching on the Mainnet devnet and returns the queue of changes once the first, the state when the watch
// started, is in it: writes after that are changes.
const watching = Effect.fnUntraced(function*(
  options: Name.watch.Options<{ readonly texts: ReadonlyArray<"url"> }>,
  transport: "http" | "webSocket" = "http"
) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const transports: Record<number, Transport> = {
    [l1.chainId]: transport === "http" ? http(l1.rpcUrl) : webSocket(l1.wsUrl)
  }
  const changes = yield* Queue.unbounded<Name.Change<{ readonly texts: ReadonlyArray<"url"> }>>()

  yield* Name.watch(options).pipe(
    Stream.runForEach((change) => Queue.offer(changes, change)),
    Effect.provide(
      Ensforge.layer({ chain: l1.chain, transports, deployment: DevnetClient.deployment(l1), publicRpc: false })
    ),
    Effect.forkChild
  )
  const first = yield* Queue.take(changes)

  return { l1, changes, first }
})

const records = { texts: ["url"] } as const

DevnetTest.layer(Mainnet, { isolate: true })("Name.watch on the Mainnet devnet", (it) => {
  it.effect("emits the state, then the records a text change sets, with its event", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("records.v1")
      const { l1, changes, first } = yield* watching({ name: fixture.name, records, pollingInterval: "50 millis" })

      const { receipt } = yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [namehash(fixture.name), "url", "https://watched.example"]
        })
      })
      const change = yield* Queue.take(changes)

      assert.deepStrictEqual([first.changed, first.events, first.records?.texts.url], [[], [], texts.url])
      assert.strictEqual(first.state.owner, Accounts.alice.address)
      assert.deepStrictEqual(change.changed, ["records"])
      assert.strictEqual(change.records?.texts.url, "https://watched.example")
      assert.strictEqual(change.blockNumber, receipt.blockNumber)
      assert.deepStrictEqual(change.events.map((event) => [event.event, event.transactionHash]), [
        ["TextChanged", receipt.transactionHash]
      ])
    }))

  it.effect("subscribes to new blocks on a WebSocket transport", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("records.v1")
      const { l1, changes } = yield* watching({ name: fixture.name, records }, "webSocket")

      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [namehash(fixture.name), "url", "https://socket.example"]
        })
      })
      const change = yield* Queue.take(changes)

      assert.deepStrictEqual([change.changed, change.records?.texts.url], [["records"], "https://socket.example"])
    }), { meta: { cases: ["F06"] } })

  it.effect("follows the owner's primary name and an owner transfer", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("records.v1")
      const v1 = DevnetClient.deployment(l1Fixture).v1!.contracts
      const { l1, changes, first } = yield* watching({
        name: fixture.name,
        primaryName: true,
        pollingInterval: "50 millis"
      })

      yield* l1.send({
        account: Accounts.alice,
        to: v1.reverseRegistrar,
        data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [fixture.name] })
      })
      const claimed = yield* Queue.take(changes)
      yield* l1.send({
        account: Accounts.alice,
        to: v1.baseRegistrar,
        data: encodeFunctionData({
          abi: Abis.v1.baseRegistrar,
          functionName: "transferFrom",
          args: [Accounts.alice.address, Accounts.bob.address, BigInt(labelhash("records-v1"))]
        })
      })
      const transferred = yield* Queue.take(changes)

      // alice's primary name is another name until she claims this one; bob's is another name too.
      assert.deepStrictEqual([first.primaryName, first.records], [false, null])
      assert.deepStrictEqual([claimed.changed, claimed.primaryName], [["primaryName"], true])
      assert.deepStrictEqual(claimed.events.map((event) => event.type), ["primary_name"])
      assert.deepStrictEqual(transferred.changed, ["owner", "registrant", "primaryName"])
      assert.deepStrictEqual([transferred.state.owner, transferred.primaryName], [Accounts.bob.address, false])
    }))

  it.effect("follows a wrapped name to its new holder", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const { name } = yield* l1Fixture.fixtures.byId("v1.wrapped.sub.unwrapped-parent")
      const { l1, changes, first } = yield* watching({ name, pollingInterval: "50 millis" })

      yield* l1.send({
        account: Accounts.bob,
        to: l1.ensV1.nameWrapper.address,
        data: encodeFunctionData({
          abi: Abis.v1.nameWrapper,
          functionName: "safeTransferFrom",
          args: [Accounts.bob.address, Accounts.carol.address, BigInt(namehash(name)), 1n, "0x"]
        })
      })
      const change = yield* Queue.take(changes)

      assert.strictEqual(first.state.owner, Accounts.bob.address)
      assert.strictEqual(change.state.owner, Accounts.carol.address)
      assert.deepStrictEqual(change.events.map((event) => event.event), ["TransferSingle"])
    }))

  it.effect("follows the record events of a resolver set while watching", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      // The name starts on the 2020 PublicResolver and moves to the current one.
      const fixture = yield* l1Fixture.fixtures.byId("resolver.2020")
      const deployment = DevnetClient.deployment(l1Fixture).v1!
      const resolver = deployment.contracts.publicResolver
      const node = namehash(fixture.name)
      const { l1, changes, first } = yield* watching({ name: fixture.name, records, pollingInterval: "50 millis" })

      yield* l1.send({
        account: Accounts.alice,
        to: deployment.contracts.registry,
        data: encodeFunctionData({ abi: Abis.v1.ensRegistry, functionName: "setResolver", args: [node, resolver] })
      })
      const moved = yield* Queue.take(changes)
      yield* l1.send({
        account: Accounts.alice,
        to: resolver,
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [node, "url", "https://moved.example"]
        })
      })
      const written = yield* Queue.take(changes)

      assert.strictEqual(first.records?.texts.url, "https://2020.example")
      assert.deepStrictEqual([moved.changed, moved.state.resolver, moved.records?.texts.url], [
        ["resolver", "records"],
        resolver,
        null
      ])
      assert.deepStrictEqual([written.changed, written.records?.texts.url], [["records"], "https://moved.example"])
    }), { meta: { cases: ["R35"] } })

  it.effect("reads the records again after a text change on the 2020 PublicResolver, whose event has no value", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("resolver.2020")
      const { l1, changes, first } = yield* watching({ name: fixture.name, records, pollingInterval: "50 millis" })

      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [namehash(fixture.name), "url", "https://2020-watched.example"]
        })
      })
      const change = yield* Queue.take(changes)

      assert.strictEqual(first.records?.texts.url, "https://2020.example")
      assert.deepStrictEqual([change.changed, change.records?.texts.url], [["records"], "https://2020-watched.example"])
      assert.deepStrictEqual(change.events.map((event) => event.event), ["TextChanged"])
    }))

  it.effect("reads an ENSv2 name's records again after a record event on its PermissionedResolver", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("records.v2")
      const { l1, changes, first } = yield* watching({ name: fixture.name, records, pollingInterval: "50 millis" })

      yield* l1.send({
        account: Accounts.bob,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setText",
          args: [bytesToHex(packetToBytes(fixture.name)), "url", "https://v2-watched.example"]
        })
      })
      const change = yield* Queue.take(changes)

      assert.strictEqual(first.state.protocol, "v2")
      assert.deepStrictEqual([change.changed, change.records?.texts.url], [["records"], "https://v2-watched.example"])
      assert.deepStrictEqual(change.events.map((event) => [event.event, event.protocol]), [["TextUpdated", "v2"]])
    }))

  it.effect("reads the state again when the head passes the expiry, without an event", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("v1.unwrapped")
      const expiry = BigInt(String(fixture.facts["expiry"]))
      const { changes, first } = yield* watching({ name: fixture.name, pollingInterval: "50 millis" })

      yield* ChainClock.warp(Mainnet, expiry)
      const change = yield* Queue.take(changes)

      assert.strictEqual(first.state.status, "registered")
      assert.deepStrictEqual([change.state.status, change.state.owner, change.events], ["grace", null, []])
      assert.isTrue(change.changed.includes("status"))
    }), { meta: { cases: ["T12"] } })

  it.effect("reads everything again when the chain reorganizes", () =>
    Effect.gen(function*() {
      const l1Fixture = yield* Devnet.chain(Mainnet, "l1")
      const fixture = yield* l1Fixture.fixtures.byId("records.v1")
      const { l1, changes } = yield* watching({ name: fixture.name, records, pollingInterval: "50 millis" })
      const snapshot = yield* l1.use((client) => client.snapshot())

      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(fixture.facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setText",
          args: [namehash(fixture.name), "url", "https://dropped.example"]
        })
      })
      const written = yield* Queue.take(changes)
      // Reverting drops the block that set the text: the watch sees a head that does not build on the last one.
      yield* l1.use((client) => client.revert({ id: snapshot }))
      const reverted = yield* Queue.take(changes)

      assert.strictEqual(written.records?.texts.url, "https://dropped.example")
      assert.deepStrictEqual([reverted.changed, reverted.records?.texts.url, reverted.events], [
        ["records"],
        texts.url,
        []
      ])
    }), { meta: { cases: ["F07"] } })
})
