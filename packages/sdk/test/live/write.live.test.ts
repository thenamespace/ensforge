import { assert, layer } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { IndexerBigname } from "@ensforge/sdk"
import { Approval, Ensforge, Name, Plan, Records, Registration, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { createWalletClient, custom, encodeFunctionData, http, toHex, UserRejectedRequestError } from "viem"
import { sepolia } from "viem/chains"
import { packetToBytes } from "viem/ens"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, minDuration, mint, rpcUrl, transports } from "./live.test-utils.ts"

const signer = accountOf("write")
const other = accountOf("write", "second")
// One storage for every client of the file: a plan one client stops, another resumes.
const storage = Plan.memoryStorage()

// A wallet that sends the first transaction it is asked to and rejects every later one, as a user closing the wallet
// after the first step would.
const stoppingWallet = () => {
  const rpc = http(rpcUrl("ENSFORGE_SEPOLIA_RPC_URL"))({ chain: sepolia })
  let sent = 0

  return createWalletClient({
    account: signer,
    chain: sepolia,
    transport: custom({
      request: ({ method, params }) =>
        method === "eth_sendRawTransaction" && ++sent > 1
          ? Promise.reject(new UserRejectedRequestError(new Error("the wallet stopped")))
          : rpc.request({ method, params })
    })
  })
}

layer(liveClient("write", { storage }), { excludeTestServices: true })("Plans and writes on Sepolia", (it) => {
  const name = `${label("write", "plans")}.eth`

  it.effect("previews a registration with records, and the chain shows the preview's changes once it is sent", () =>
    Effect.gen(function*() {
      yield* mint("usdc", signer.address)
      const plan = yield* Write.prepare(
        Registration.register({ names: name, duration: minDuration, records: { texts: { url: "https://plan.live" } } })
      )

      const preview = yield* Plan.preview({ plan })
      yield* Write.send(plan)
      const state = yield* Name.get({ name })
      const url = yield* Records.getText({ name, key: "url" })

      const fields = new Map(preview.changes.map((change) => [change.field, change]))
      assert.deepInclude(fields.get("status"), { name, before: "available", after: state.status })
      assert.deepInclude(fields.get("owner"), { name, before: null, after: state.owner })
      assert.deepInclude(fields.get("text"), { key: "url", before: null, after: url })
    }))

  it.effect("simulates, estimates and previews a record change, and round-trips its plan through JSON", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(Records.set({ name, texts: { description: "previewed" } }))

      const simulation = yield* Write.simulate(plan)
      const estimate = yield* Write.estimateGas(plan)
      const preview = yield* Plan.preview({ plan })
      const decoded = yield* Effect.fromResult(Plan.fromJson(Plan.toJson(plan)))
      yield* Write.send(plan)
      const description = yield* Records.getText({ name, key: "description" })

      assert.deepStrictEqual([simulation.ok, simulation.steps.map((step) => step.ok)], [true, [true]])
      assert.isTrue(estimate.gas > 21_000n)
      assert.strictEqual(estimate.value, 0n)
      assert.deepStrictEqual(preview.changes, [
        { field: "text", name, key: "description", before: null, after: description }
      ])
      assert.deepStrictEqual(decoded, plan)
    }))

  it.effect("previews an operator approval on the name's registry, and the chain shows it once sent", () =>
    Effect.gen(function*() {
      // An operator covers every name the signer holds on the registry, so an earlier run's approval is still there:
      // the write flips it.
      const operator = { name, owner: signer.address, operator: other.address }
      const before = yield* Approval.getOperator(operator)
      const write = Approval.setOperator({ name, operator: other.address, approved: !before })

      const preview = yield* Write.prepare(write).pipe(Effect.flatMap((plan) => Plan.preview({ plan })))
      yield* Write.send(write)
      const after = yield* Approval.getOperator(operator)

      assert.deepStrictEqual(
        preview.changes.map((change) => change.field === "operator" && [change.before, change.after]),
        [[before, after]]
      )
      assert.strictEqual(after, !before)
    }))

  it.effect("refuses a token approval and a resolver delegate on an ENSv2 name before sending", () =>
    Effect.gen(function*() {
      const token = yield* Effect.flip(Write.prepare(Approval.setToken({ name, to: other.address })))
      const delegate = yield* Effect.flip(
        Write.prepare(Approval.setDelegate({ name, delegate: other.address, approved: true }))
      )

      assert.deepStrictEqual(
        [[token._tag, token.reason._tag], [delegate._tag, delegate.reason._tag]],
        [["NameError", "UnsupportedProtocol"], ["ResolverError", "ResolverProfileUnsupported"]]
      )
    }))

  it.effect("sends a plan merged from three, each step in order", () =>
    Effect.gen(function*() {
      const plans = yield* Effect.forEach(["one", "two", "three"], (value) =>
        Write.prepare(Records.set({ name, texts: { [`merged.${value}`]: value } })))

      const merged = yield* Effect.fromResult(Plan.merge([plans[0]!, plans[1]!, plans[2]!]))
      const result = yield* Write.send(merged)
      const texts = yield* Records.get({ name, texts: ["merged.one", "merged.two", "merged.three"] })

      assert.strictEqual(merged.steps.length, 3)
      assert.strictEqual(result.receipts.length, 3)
      assert.deepStrictEqual(texts.texts, { "merged.one": "one", "merged.two": "two", "merged.three": "three" })
    }))

  it.effect(
    "lists a plan the wallet stopped after its first step, takes a step sent outside, and resumes the rest",
    () =>
      Effect.gen(function*() {
        const writes = [
          Records.set({ name, texts: { "resumed.one": "one" } }),
          Records.set({ name, texts: { "resumed.two": "two" } }),
          Records.set({ name, texts: { "resumed.three": "three" } })
        ] as const
        const stopping = Ensforge.layer({
          chain: sepolia,
          transports: transports(),
          wallet: stoppingWallet(),
          indexer: IndexerBigname.make(),
          storage,
          publicRpc: false
        })

        const stopped = yield* Effect.flip(Write.send(writes).pipe(Effect.provide(stopping)))
        const id = stopped.planId ?? ""
        const progress = yield* Write.getProgress({ id })
        const listed = yield* Write.listProgress({ account: signer.address, status: progress.status })
        const [first, second, third] = progress.plan.steps
        const outside = yield* Write.send(Write.fromCalls({ calls: second!.calls }))
        const reconciled = yield* Write.reconcile({ id, step: second!.id, hash: outside.hash })
        const events: Array<string> = []
        yield* Write.resume({ id }, { onStep: (event) => events.push(`${event.step.id}:${event.status}`) })
        const finished = yield* Write.getProgress({ id })
        const progressJson = yield* Effect.fromResult(Plan.progressFromJson(Plan.toJson(finished)))
        const texts = yield* Records.get({ name, texts: ["resumed.one", "resumed.two", "resumed.three"] })

        assert.deepStrictEqual([stopped._tag, stopped.reason._tag], ["WalletError", "UserRejected"])
        assert.deepStrictEqual(Object.keys(progress.submitted), [first!.id])
        assert.isTrue(listed.some((listed) => listed.plan.id === id))
        assert.deepStrictEqual(reconciled.submitted[second!.id], [outside.hash])
        assert.deepStrictEqual(events.filter((event) => event.startsWith(third!.id)), [
          `${third!.id}:submitted`,
          `${third!.id}:confirmed`
        ])
        assert.strictEqual(finished.status, "completed")
        assert.deepStrictEqual(progressJson, finished)
        assert.deepStrictEqual(texts.texts, { "resumed.one": "one", "resumed.two": "two", "resumed.three": "three" })
      })
  )

  it.effect("sends a raw call built outside ensforge", () =>
    Effect.gen(function*() {
      const { resolver } = yield* Name.get({ name })

      yield* Write.send(Write.fromCalls({
        calls: [{
          to: resolver!,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedResolver,
            functionName: "setText",
            args: [toHex(packetToBytes(name)), "raw", "sent raw"]
          })
        }]
      }))
      const raw = yield* Records.getText({ name, key: "raw" })

      assert.strictEqual(raw, "sent raw")
    }))

  it.effect("refuses to send a plan from an account that is not its signer", () =>
    Effect.gen(function*() {
      const plan = yield* Write.prepare(Records.set({ name, texts: { url: "https://not-mine.live" } }))

      const error = yield* Effect.flip(Write.send(plan).pipe(Effect.provide(liveClient("write", { role: "second" }))))

      assert.deepStrictEqual([error._tag, error.reason._tag], ["PlanError", "PlanAccountMismatch"])
    }))
})
