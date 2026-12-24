import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import type { Write as PromiseWrite } from "@ensforge/sdk"
import { Records, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { encodeFunctionData, type Hex, namehash, parseEventLogs } from "viem"

import { safeOn } from "./safe.test-utils.ts"

// The write every test sends from its Safe: the Safe's reverse name.
const setName = (reverseRegistrar: Hex) =>
  Write.fromCalls({
    operation: "Test.setName",
    calls: [{
      to: reverseRegistrar,
      data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: ["safe.eth"] })
    }]
  })

const executionsIn = (logs: Parameters<typeof parseEventLogs>[0]["logs"]) =>
  parseEventLogs({ abi: Abis.safe.safe, eventName: "ExecutionSuccess", logs }).map((log) => log.args.txHash)

DevnetTest.layer(Mainnet, { isolate: true })("Write.send from a Safe on the Mainnet devnet", (it) => {
  it.effect(
    "resolves a 1-of-1 Safe's write to the transaction that executed it",
    () =>
      Effect.gen(function*() {
        const { l1, layer, proposals } = yield* safeOn({
          owners: [Accounts.alice],
          threshold: 1,
          executeWith: [Accounts.alice]
        })
        const events: Array<string> = []

        const result = yield* Write.send(setName(l1.ensV1.reverseRegistrar.address), {
          onStep: (event) => events.push(event.status)
        }).pipe(Effect.provide(layer))

        assert.strictEqual(proposals.length, 1)
        assert.deepStrictEqual(executionsIn(result.receipts.at(-1)!.logs), [proposals[0]!.safeTxHash])
        assert.deepStrictEqual(result.hashes, [result.hash])
        assert.deepStrictEqual(events, ["awaiting-signatures", "submitted", "confirmed"])
      }),
    { meta: { cases: ["A13"] } }
  )

  it.effect(
    "waits for a 2-of-2 Safe's owners to sign, then resolves to their execution",
    () =>
      Effect.gen(function*() {
        const { l1, layer, execute } = yield* safeOn({ owners: [Accounts.alice, Accounts.bob], threshold: 2 })
        const awaiting = yield* Deferred.make<PromiseWrite.Write.Event>()

        const fiber = yield* Effect.forkChild(
          Write.send(setName(l1.ensV1.reverseRegistrar.address), {
            onStep: (event) => {
              if (event.status === "awaiting-signatures") Deferred.doneUnsafe(awaiting, Exit.succeed(event))
            }
          }).pipe(Effect.provide(layer))
        )
        const event = yield* Deferred.await(awaiting)
        const executed = yield* execute(event.safeTxHash!, [Accounts.alice, Accounts.bob])
        const result = yield* Fiber.join(fiber)

        assert.strictEqual(event.threshold, 2)
        assert.strictEqual(result.hash, executed.hash)
        assert.strictEqual(result.receipts.at(-1)?.status, "success")
      }),
    { meta: { cases: ["A13"] } }
  )

  it.effect(
    "sends merged writes as one Safe transaction when the Safe's wallet bundles",
    () =>
      Effect.gen(function*() {
        const { l1, layer, execute, proposals } = yield* safeOn({
          owners: [Accounts.alice, Accounts.bob],
          threshold: 2,
          bundles: true
        })
        const awaiting: Array<string> = []
        const proposed = yield* Deferred.make<Hex>()

        const fiber = yield* Effect.forkChild(
          Write.send([setName(l1.ensV1.reverseRegistrar.address), setName(l1.ensV1.reverseRegistrar.address)], {
            onStep: (event) => {
              if (event.status !== "awaiting-signatures") return
              awaiting.push(event.step.id)
              Deferred.doneUnsafe(proposed, Exit.succeed(event.safeTxHash!))
            }
          }).pipe(Effect.provide(layer))
        )
        const safeTxHash = yield* Deferred.await(proposed)
        const executed = yield* execute(safeTxHash, [Accounts.alice, Accounts.bob])
        const result = yield* Fiber.join(fiber)

        assert.strictEqual(proposals.length, 1)
        assert.deepStrictEqual(awaiting, ["0.calls", "1.calls"])
        assert.strictEqual(result.bundleId, safeTxHash)
        assert.deepStrictEqual(result.hashes, [executed.hash])
      }),
    { meta: { cases: ["A13"] } }
  )

  it.effect(
    "waits for the same Safe transaction on resume instead of proposing it again",
    () =>
      Effect.gen(function*() {
        let down = false
        const { l1, layer, execute, proposals } = yield* safeOn({
          owners: [Accounts.alice, Accounts.bob],
          threshold: 2,
          beforeRpc: (method) => {
            if (down && method === "eth_getCode") throw new Error("fetch failed")
          }
        })
        const awaiting = yield* Deferred.make<PromiseWrite.Write.Event>()
        const fiber = yield* Effect.forkChild(
          Write.send(setName(l1.ensV1.reverseRegistrar.address), {
            onStep: (event) => {
              if (event.status === "awaiting-signatures") Deferred.doneUnsafe(awaiting, Exit.succeed(event))
            }
          }).pipe(Effect.provide(layer))
        )
        const event = yield* Deferred.await(awaiting)
        yield* Fiber.interrupt(fiber)
        // An RPC that cannot say whether the signer is a Safe stops the resume before the wallet is asked.
        down = true
        const failed = yield* Effect.flip(Write.resume({ id: event.planId }).pipe(Effect.provide(layer)))
        down = false
        const executed = yield* execute(event.safeTxHash!, [Accounts.alice, Accounts.bob])

        const saved = yield* Write.getProgress({ id: event.planId }).pipe(Effect.provide(layer))
        const result = yield* Write.resume({ id: event.planId }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(saved.safeTransactions?.[event.step.id]?.safeTxHash, event.safeTxHash)
        assert.strictEqual(failed.reason._tag, "RpcRequestFailed")
        assert.strictEqual(proposals.length, 1)
        assert.strictEqual(result.hash, executed.hash)
      }),
    { meta: { cases: ["A15"] } }
  )

  it.effect(
    "fails with SafeExecutionFailed when the Safe executes calls that fail",
    () =>
      Effect.gen(function*() {
        // A Safe transaction with `safeTxGas` logs `ExecutionFailure` instead of reverting when its calls fail.
        const { l1, layer, safe, proposals } = yield* safeOn({
          owners: [Accounts.alice],
          threshold: 1,
          executeWith: [Accounts.alice],
          safeTxGas: BigInt(500_000)
        })
        // The Safe does not own `eth`, so the registry refuses.
        const takeEth = Write.fromCalls({
          operation: "Test.takeEth",
          calls: [{
            to: l1.ensV1.registry.address,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setOwner",
              args: [namehash("eth"), safe]
            })
          }]
        })

        const error = yield* Effect.flip(Write.send(takeEth, { simulate: false }).pipe(Effect.provide(layer)))

        const { reason } = error
        assert(reason._tag === "SafeExecutionFailed")
        assert.strictEqual(reason.safe, safe)
        assert.strictEqual(reason.safeTxHash, proposals[0]?.safeTxHash)
      }),
    { meta: { cases: ["A14"] } }
  )

  it.effect("fails with ReceiptTimeout naming the Safe transaction when the owners do not sign in time", () =>
    Effect.gen(function*() {
      const { l1, layer, proposals } = yield* safeOn({ owners: [Accounts.alice, Accounts.bob], threshold: 2 })

      const error = yield* Effect.flip(
        Write.send(setName(l1.ensV1.reverseRegistrar.address), { safeTimeout: 300 }).pipe(Effect.provide(layer))
      )

      assert.deepInclude(error.reason, { _tag: "ReceiptTimeout", safeTxHash: proposals[0]?.safeTxHash })
    }))

  it.effect(
    "fails before signing an off-chain step from a Safe, since gateways only recover EOA signatures",
    () =>
      Effect.gen(function*() {
        const { l1, layer, proposals, requests } = yield* safeOn({
          owners: [Accounts.alice],
          threshold: 1,
          executeWith: [Accounts.alice]
        })
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

        const error = yield* Effect.flip(
          Write.send([setName(l1.ensV1.reverseRegistrar.address), Records.set({ name, texts: { note: "safe" } })])
        ).pipe(Effect.provide(layer))

        assert.strictEqual(error.reason._tag, "OffchainSignerUnsupported")
        assert.strictEqual(proposals.length, 0)
        assert.notInclude(requests, "eth_signTypedData_v4")
      }),
    { meta: { cases: ["A17"] } }
  )
})
