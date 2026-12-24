import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Registry, Write } from "@ensforge/sdk/effect"
import { make as makeReader } from "@ensforge/sdk/internal/rpc/reader"
import { operationHandler } from "@ensforge/sdk/internal/write/erc7884"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { encodeFunctionData, http, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { encodedString, resolve, textCall } from "@ensforge/testing/test/chain/chain.test-utils"

// An ensforge client on the devnet's L1 that signs as `account`, with a plan storage of its own per test.
const ensforgeOn = Effect.fnUntraced(function*(account: PrivateKeyAccount = Accounts.alice) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account,
    storage: Plan.memoryStorage()
  })
  const setName = (name: string) =>
    Write.fromCalls({
      operation: "Test.setName",
      calls: [{
        to: l1.ensV1.reverseRegistrar.address,
        data: encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
      }]
    })

  return { l1, layer, setName }
})

DevnetTest.layer(Mainnet, { isolate: true })("Write plans on the Mainnet devnet", (it) => {
  it.effect("reports each step as it is submitted and confirmed, in order", () =>
    Effect.gen(function*() {
      const { layer, setName } = yield* ensforgeOn()
      const events: Array<string> = []

      yield* Write.send([setName("a.eth"), setName("b.eth")], {
        onStep: (event) => events.push(`${event.step.id}:${event.status}`)
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(events, [
        "0.calls:submitted",
        "0.calls:confirmed",
        "1.calls:submitted",
        "1.calls:confirmed"
      ])
    }))

  it.effect(
    "refuses a plan prepared before the name's token changed, before any transaction",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn()
        const name = yield* l1.fixtures.byId("v2.registered")
        const tokenId = BigInt(String(name.facts["tokenId"]))
        const registry = l1.ensV2.ethRegistry.address
        const plan = yield* Write.prepare(Write.fromCalls({
          calls: [{
            to: registry,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "safeTransferFrom",
              args: [Accounts.alice.address, Accounts.bob.address, tokenId, 1n, "0x"]
            })
          }]
        })).pipe(Effect.provide(layer))
        // Granting a role regenerates the name's token id.
        yield* l1.send({
          account: Accounts.alice,
          to: registry,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "grantRoles",
            args: [tokenId, Roles.registry.setResolver, Accounts.bob.address]
          })
        })
        const nonce = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

        const error = yield* Effect.flip(Write.send(plan).pipe(Effect.provide(layer)))
        const after = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

        assert.deepInclude(error, { _tag: "PlanError", planId: plan.id })
        assert.strictEqual(error.reason._tag, "PlanStale")
        assert.strictEqual(after, nonce)
      }),
    { meta: { cases: ["T16", "M:E5"] } }
  )

  it.effect(
    "refuses a subregistry attach prepared before another subregistry was attached, before any transaction",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn()
        const name = yield* l1.fixtures.byId("v2.registered")
        const { value } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))
        const plan = yield* Write.prepare(Registry.attach({ name: name.name, registry: value.registry })).pipe(
          Effect.provide(layer)
        )
        yield* l1.send({
          account: Accounts.alice,
          to: l1.ensV2.ethRegistry.address,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "setSubregistry",
            args: [BigInt(String(name.facts["tokenId"])), value.registry]
          })
        })
        const nonce = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

        const error = yield* Effect.flip(Write.send(plan).pipe(Effect.provide(layer)))
        const after = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))

        assert.deepInclude(error, { _tag: "PlanError", planId: plan.id })
        assert.strictEqual(error.reason._tag, "PlanStale")
        assert.strictEqual(after, nonce)
      }),
    { meta: { cases: ["T16", "M:E5"] } }
  )

  it.effect("resumes a routed plan only through its route, following the step's reference", () =>
    Effect.gen(function*() {
      const { l1, layer, setName } = yield* ensforgeOn()
      let sends = 0
      const relay = Write.via({
        id: "relay",
        send: (step) =>
          Effect.suspend(() => {
            sends++
            const [call] = step.calls

            return l1.send({ account: Accounts.alice, to: call!.to, data: call!.data })
          }).pipe(Effect.map(({ hash }) => hash)),
        status: (reference) => Effect.succeed({ status: "success" as const, hashes: [reference as `0x${string}`] })
      })
      const events: Array<string> = []

      const sent = yield* Write.send(setName("a.eth"), {
        via: relay,
        onStep: (event) => events.push(`${event.status}:${event.reference ?? ""}`)
      }).pipe(Effect.provide(layer))
      const progress = yield* Write.getProgress({ id: sent.plan.id }).pipe(Effect.provide(layer))
      const unsent = { ...progress, status: "pending" as const, submitted: {} }
      const refused = yield* Effect.flip(Write.resume(unsent).pipe(Effect.provide(layer)))
      const resumed = yield* Write.resume(unsent, { via: relay }).pipe(Effect.provide(layer))
      // The transaction the route first named was replaced, and the node forgot it.
      const latest = yield* Write.getProgress({ id: sent.plan.id }).pipe(Effect.provide(layer))
      const replaced = yield* Write.resume(
        { ...latest, submitted: { calls: [`0x${"ab".repeat(32)}`] } },
        { via: relay }
      ).pipe(Effect.provide(layer))

      assert.deepStrictEqual(events, [`submitted:${sent.hash}`, "confirmed:"])
      assert.deepStrictEqual(progress.references, { calls: sent.hash })
      assert.strictEqual(refused.reason._tag, "PlanRouteRequired")
      assert.deepStrictEqual(resumed.hashes, sent.hashes)
      assert.deepStrictEqual(replaced.hashes, sent.hashes)
      assert.strictEqual(sends, 1)
    }))

  it.effect("reconciles a step with a transaction sent elsewhere, refusing one that is not the step's", () =>
    Effect.gen(function*() {
      const { l1, layer, setName } = yield* ensforgeOn()
      const plan = yield* Write.prepare(setName("a.eth")).pipe(Effect.provide(layer))
      const [call] = plan.calls
      const own = yield* l1.send({ account: Accounts.alice, to: call!.to, data: call!.data })
      const unrelated = yield* l1.send({ account: Accounts.bob, to: Accounts.carol.address, value: 1n })

      const result = yield* Effect.gen(function*() {
        // Sending saves the plan's progress, which reconciling then corrects.
        yield* Write.send(plan)
        const refused = yield* Effect.flip(
          Write.reconcile({ id: plan.id, step: "calls", hash: unrelated.hash })
        )
        const reconciled = yield* Write.reconcile({ id: plan.id, step: "calls", hash: own.hash })

        return { refused, reconciled }
      }).pipe(Effect.provide(layer))

      assert.deepInclude(result.refused.reason, { _tag: "InvalidArgument", argument: "hash" })
      assert.deepStrictEqual(result.reconciled.submitted, { calls: [own.hash] })
    }))

  it.effect("signs an ERC-7884 off-chain step and posts it to the resolver's gateway", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn()
      const bob = yield* ensforgeOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("resolver.offchain-database")
      const resolver = l1.mocks.resolvers.offchainDatabase.address
      const data = encodeFunctionData({
        abi: Abis.v1.publicResolver,
        functionName: "setText",
        args: [namehash(name), "com.ensforge.note", "written by ensforge"]
      })
      const plan = yield* Effect.gen(function*() {
        const ens = yield* Ensforge.Ensforge
        const handler = yield* operationHandler(Result.getOrThrow(makeReader(ens, {}, {})), resolver, data)
        assert.strictEqual(handler._tag, "Offchain")

        return {
          id: "offchain",
          operation: "Test.offchain",
          chainId: l1.chainId,
          steps: [{
            id: "note",
            description: "Set the note",
            calls: [],
            ...(handler._tag === "Offchain" ? { offchain: handler.write } : {})
          }],
          calls: [],
          requirements: [],
          warnings: [],
          deploys: []
        } satisfies Plan.Plan
      }).pipe(Effect.provide(layer))

      const refused = yield* Effect.flip(Write.send(plan).pipe(Effect.provide(bob.layer)))
      const sent = yield* Write.send(plan).pipe(Effect.provide(layer))
      const stored = yield* resolve(l1, name, textCall(name, "com.ensforge.note"))

      assert.deepInclude(refused.reason, { _tag: "OffchainWriteFailed", status: 401 })
      assert.deepStrictEqual(sent.hashes, [])
      assert.strictEqual(stored, encodedString("written by ensforge"))
    }))
})
