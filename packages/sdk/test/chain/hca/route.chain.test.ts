import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { HcaExecutor as PromiseHcaExecutor } from "@ensforge/sdk"
import { Ensforge, Hca, HcaExecutor, Name, PrimaryName, Records, Resolver, Write } from "@ensforge/sdk/effect"
import { bundler } from "@ensforge/sdk/internal/hca/executors/bundler"
import { membersOf } from "@ensforge/sdk/internal/hca/executors/make"
import { make as makeReader } from "@ensforge/sdk/internal/rpc/reader"
import { explain } from "@ensforge/sdk/internal/write/explain"
import { context } from "@ensforge/sdk/internal/write/route"
import { planInput } from "@ensforge/sdk/internal/write/tuple"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as TestClock from "effect/testing/TestClock"
import { type Address, encodeFunctionData, parseEther } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const text = (name: string) => Effect.map(Records.get({ name, texts: ["url"] }), ({ texts }) => texts.url)

DevnetTest.layer(Mainnet)("Hca.route on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "deploys a resolver as the HCA, then writes records through it from the owner's wallet and the bundler",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.bob)
          const { name } = yield* l1.fixtures.byId("records.v2")
          const sponsored = HcaExecutor.bundler({ url: l1.aa.bundler!.url, paymaster: l1.aa.paymaster!.url })

          const result = yield* Effect.gen(function*() {
            const hca = yield* Hca.predictAddress()
            const deployed = yield* Write.send(Resolver.deploy(), { via: Hca.route() })
            yield* Write.send(Resolver.set({ name, resolver: deployed.value.resolver }))
            const owner = yield* Write.send(Records.set({ name, texts: { url: "https://owner.example" } }), {
              via: Hca.route()
            })
            const fromOwner = yield* text(name)
            const bundled = yield* Write.send(Records.set({ name, texts: { url: "https://bundler.example" } }), {
              via: Hca.route({ executors: [sponsored] })
            })
            const fromBundler = yield* text(name)

            return { hca, deployed, owner, bundled, fromOwner, fromBundler }
          }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(result.deployed.plan.steps.map(({ id }) => id), ["hca-setup", "deploy"])
          assert.strictEqual(result.deployed.plan.account, result.hca)
          assert.deepStrictEqual(result.deployed.plan.deploys.map(({ contract }) => contract), ["resolver", "hca"])
          assert.deepStrictEqual(result.owner.plan.steps.map(({ id }) => id), ["records"])
          assert.strictEqual(result.fromOwner, "https://owner.example")
          assert.strictEqual(result.fromBundler, "https://bundler.example")
          assert.lengthOf(result.bundled.hashes, 1)
        }),
      { meta: { cases: ["M:D9"] } }
    )

    it.effect("lets the bundler deploy the HCA and pay from its balance, with Pimlico's gas prices", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.carol)
        const executor = bundler({ url: l1.aa.bundler!.url, gasPrice: "pimlico" })

        const result = yield* Effect.gen(function*() {
          const hca = yield* Hca.predictAddress()
          yield* l1.use((client) => client.setBalance({ address: hca, value: parseEther("1") }))
          const before = yield* l1.use((client) => client.getBalance({ address: accounts.user.address }))
          const sent = yield* Write.send(
            Hca.execute({ calls: [{ to: accounts.user.address, data: "0x", value: 5n }] }),
            {
              via: Hca.route({ executors: [executor] })
            }
          )
          const after = yield* l1.use((client) => client.getBalance({ address: accounts.user.address }))
          const account = yield* Hca.get()

          return { sent, received: after - before, deployed: account.deployed }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(result.sent.plan.steps.map(({ id }) => id), ["execute"])
        assert.strictEqual(result.received, 5n)
        assert.isTrue(result.deployed)
      }))

    it.effect("fails HcaExecutionTimeout when a UserOperation stays pending past the timeout", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const executor = PromiseHcaExecutor.bundler({ url: l1.aa.bundler!.url, paymaster: l1.aa.paymaster!.url })
        yield* l1.aa.bundler!.setBundling("manual")

        const { pending, timedOut } = yield* Effect.gen(function*() {
          const ens = yield* Ensforge.Ensforge
          const viaContext = yield* context(ens, l1.chainId, accounts.alice.address)
          const { send, status } = membersOf(executor)
          const hca = yield* Hca.predictAddress()
          const reference = yield* send!(
            {
              chainId: l1.chainId,
              hca,
              owner: accounts.alice.address,
              deployed: false,
              calls: [{ to: accounts.user.address, data: "0x", value: 0n }],
              description: "pending"
            },
            viaContext,
            ens
          )
          const pending = yield* status!(reference, viaContext, ens)
          yield* TestClock.adjust("180 seconds")
          const timedOut = yield* Effect.flip(status!(reference, viaContext, ens))

          return { pending, timedOut }
        }).pipe(Effect.provide([layer, TestClock.layer()]))

        assert.deepStrictEqual(pending, { status: "pending" })
        assert.strictEqual(timedOut.reason._tag, "HcaExecutionTimeout")
      }))

    it.effect("sends the owner's primary name from the wallet, since reverse registrars name their caller", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")

        const { sent, primary } = yield* Effect.gen(function*() {
          const sent = yield* Write.send(PrimaryName.set({ name }), { via: Hca.route() })
          const primary = yield* PrimaryName.get({ address: accounts.alice.address })

          return { sent, primary }
        }).pipe(Effect.provide(layer))

        assert.isTrue(sent.plan.steps.every((step) => step.from === "signer"))
        assert.include(sent.plan.warnings.map(({ code }) => code), "PRIMARY_NAME_ROUTED_TO_SIGNER")
        assert.strictEqual(primary, name)
      }))

    it.effect(
      "refuses a name token sent to the HCA",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.bob)
          const { name } = yield* l1.fixtures.byId("records.v2")

          const refused = yield* Effect.gen(function*() {
            const { value } = yield* Write.send(Hca.deploy())

            return yield* Effect.flip(Write.send(Name.transfer({ name, to: value.address })))
          }).pipe(Effect.provide(layer))

          assert.deepInclude(refused, { _tag: "AuthorizationError", code: "TRANSFER_DISALLOWED" })
        }),
      { meta: { cases: ["Z01"] } }
    )

    it.effect("checks a routed record write for the HCA, the account the resolver sees, not for the signer", () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(accounts.alice)
        const bob = yield* signerOn(accounts.bob)
        const { name, facts } = yield* alice.l1.fixtures.byId("records.v1")
        const write = Records.set({ name, texts: { url: "https://hca.example" } })

        // Alice owns the name and makes Bob's HCA an operator on its PublicResolver; Bob himself may not write.
        const bobHca = yield* Hca.predictAddress().pipe(Effect.provide(bob.layer))
        yield* alice.l1.send({
          account: accounts.alice,
          to: factAddress(facts, "resolver"),
          data: encodeFunctionData({
            abi: Abis.v1.publicResolver,
            functionName: "setApprovalForAll",
            args: [bobHca, true]
          })
        })
        const signerRefused = yield* Effect.flip(Write.prepare(write)).pipe(Effect.provide(bob.layer))
        yield* Write.send(write, { via: Hca.route() }).pipe(Effect.provide(bob.layer))
        const url = yield* text(name).pipe(Effect.provide(alice.layer))
        const aliceHca = yield* Hca.predictAddress().pipe(Effect.provide(alice.layer))
        const hcaRefused = yield* Effect.flip(Write.prepare(write, { via: Hca.route() })).pipe(
          Effect.provide(alice.layer)
        )

        assert.deepInclude(signerRefused, { _tag: "AuthorizationError", account: accounts.bob.address })
        assert.strictEqual(url, "https://hca.example")
        assert.deepInclude(hcaRefused, { _tag: "AuthorizationError", account: aliceHca })
        assert.strictEqual(hcaRefused.reason._tag, "NotOwner")
      }))

    it.effect("explains a routed write's revert for the HCA its calls ran as, not for the signer", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.unwrapped")
        const approve = (hca: Address, approved: boolean) =>
          l1.send({
            account: accounts.alice,
            to: l1.ensV1.registry.address,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setApprovalForAll",
              args: [hca, approved]
            })
          })

        const result = yield* Effect.gen(function*() {
          const ens = yield* Ensforge.Ensforge
          const { value: hca } = yield* Write.send(Hca.deploy())
          // The HCA plans as the owner's registry operator, then loses the approval before the plan runs.
          yield* approve(hca.address, true)
          const prepared = yield* planInput(ens, Name.setTtl({ name, ttl: 60n }), accounts.alice.address, Hca.route())
          yield* approve(hca.address, false)
          const simulation = yield* Write.simulate(prepared.plan)
          const reverted = simulation.steps.find((step) => step.error !== undefined)?.error
          const reader = Result.getOrThrow(makeReader(ens, {}, { operation: "Name.setTtl" }))
          const routed = reverted === undefined
            ? undefined
            : yield* explain(reverted, prepared.plan, reader, prepared.explanation)
          const signed = reverted === undefined
            ? undefined
            : yield* explain(reverted, prepared.plan, reader, { ...prepared.explanation, sender: undefined })

          return { hca: hca.address, reverted, routed, signed }
        }).pipe(Effect.provide(layer))

        assert.isDefined(result.reverted)
        assert.deepInclude(result.routed, { _tag: "AuthorizationError", account: result.hca })
        assert.strictEqual(result.routed?.reason._tag, "NotOwner")
        // The signer owns the name, so checking it finds nothing to explain.
        assert.strictEqual(result.signed?._tag, "ChainError")
      }))

    it.effect("resumes a routed plan only through the route, following its references", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.carol)

        const result = yield* Effect.gen(function*() {
          const { value } = yield* Write.send(Hca.deploy())
          yield* l1.use((client) => client.setBalance({ address: value.address, value: parseEther("1") }))
          const execute = Hca.execute({ calls: [{ to: accounts.user.address, data: "0x", value: 1n }] })
          const sent = yield* Write.send(execute, { via: Hca.route() })
          const progress = yield* Write.getProgress({ id: sent.plan.id })
          const unsent = { ...progress, status: "pending" as const, submitted: {} }
          const before = yield* l1.use((client) => client.getBalance({ address: accounts.user.address }))
          const refused = yield* Effect.flip(Write.resume(unsent))
          const resumed = yield* Write.resume(unsent, { via: Hca.route() })
          const after = yield* l1.use((client) => client.getBalance({ address: accounts.user.address }))

          return { sent, progress, refused, resumed, moved: after - before }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(Object.keys(result.progress.references), ["execute"])
        assert.strictEqual(result.refused.reason._tag, "PlanRouteRequired")
        assert.deepStrictEqual(result.resumed.hashes, result.sent.hashes)
        assert.strictEqual(result.moved, 0n)
      }))
  })
})
