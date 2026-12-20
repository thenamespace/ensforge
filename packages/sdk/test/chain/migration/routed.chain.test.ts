import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import type { Plan } from "@ensforge/sdk"
import { Hca, Migration, Name, Records, Registration, Write } from "@ensforge/sdk/effect"
import { innerCalls } from "@ensforge/sdk/internal/hca/calls"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData, isAddressEqual, namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { funds } from "../registration/registration.test-utils.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

const ids = (plan: Plan.Plan) => plan.steps.map((step) => step.id)

// The calls the HCA runs in `plan`: the inner calls of every call to it.
const hcaCalls = (plan: Plan.Plan) =>
  Arr.flatMap(
    plan.calls,
    (call) =>
      plan.account !== undefined && isAddressEqual(call.to, plan.account)
        ? Result.getOrElse(innerCalls(call), () => [])
        : []
  )

DevnetTest.layer(Mainnet, { isolate: true })("Migration.migrate through Hca.route on the Mainnet devnet", (it) => {
  // M27: MigrationHelper moves the tokens for the owner's certified HCA; the HCA never becomes an operator, and the
  // approval the route gave MigrationHelper is revoked after.
  it.effect(
    "migrates unwrapped, wrapped and a locked parent with its locked child through MigrationHelper",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const family = yield* l1.fixtures.byId("migration.run.family")
        const wrapped = yield* l1.fixtures.byId("v1.wrapped")
        const unwrapped = yield* l1.fixtures.byId("v1.unwrapped.manager")
        const names = [String(family.facts["child"]), family.name, wrapped.name, unwrapped.name]

        const { hca, result, states } = yield* Effect.gen(function*() {
          const hca = yield* Hca.predictAddress()
          const result = yield* Write.send(Migration.migrate({ names, resolver: "keep" }), { via: Hca.route() })
          const states = yield* Effect.forEach(names, (name) => Name.get({ name }))

          return { hca, result, states }
        }).pipe(Effect.provide(layer))
        const hcaOperator = yield* approvedOnWrapper(l1, hca)
        const helperOperator = yield* approvedOnWrapper(l1, l1.ensV2.migrationHelper.address)
        const helperCalls = Arr.filter(
          hcaCalls(result.plan),
          (call) => isAddressEqual(call.to, l1.ensV2.migrationHelper.address)
        )

        for (const state of states) {
          assert.deepInclude(state, { kind: "v2-migrated", owner: accounts.alice.address }, state.name)
        }
        assert.isNotEmpty(helperCalls)
        assert.isFalse(hcaOperator)
        assert.isFalse(helperOperator)
      }),
    { meta: { cases: ["M20", "M:D9"] } }
  )

  // H12: PublicResolverV2 lets only the name's owner, or a delegate, write its records, so the owner delegates the
  // route's account before the transfer and takes the delegation back after the copy.
  it.effect(
    "copies a locked name's records to PublicResolverV2 as the HCA, delegated and undelegated by the owner",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("migration.records.locked-resolver")
        const records = { texts: { url: "https://routed.example" } }

        const { delegated, hca, result, url } = yield* Effect.gen(function*() {
          const hca = yield* Hca.predictAddress()
          const result = yield* Write.send(Migration.migrate({ names: { name, records } }), { via: Hca.route() })
          const url = (yield* Records.get({ name, texts: ["url"] })).texts.url
          const delegated = yield* isDelegate(l1, name, hca)

          return { delegated, hca, result, url }
        }).pipe(Effect.provide(layer))

        assert.strictEqual(result.plan.account, hca)
        assert.includeMembers(ids(result.plan), ["delegate", "undelegate"])
        assert.strictEqual(url, records.texts.url)
        assert.isFalse(delegated)
      })
  )

  it.effect(
    "takes back the delegation an interrupted routed migration left, when its records already landed",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("migration.records.locked-resolver")
        const records = { texts: { url: "https://routed.example" } }

        const { delegatedBefore, delegatedAfter, resumed } = yield* Effect.gen(function*() {
          const hca = yield* Hca.predictAddress()
          // An interrupted routed run: the name migrated and its records were copied by the HCA, which is still
          // the owner's delegate on PublicResolverV2.
          yield* Write.send(Migration.migrate({ names: { name, records } }))
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV2.publicResolver.address,
            data: encodeFunctionData({
              abi: Abis.v2.publicResolver,
              functionName: "approve",
              args: [namehash(name), hca, true]
            })
          })
          const delegatedBefore = yield* isDelegate(l1, name, hca)

          const resumed = yield* Write.send(Migration.migrate({ names: name, resume: true }), { via: Hca.route() })
          const delegatedAfter = yield* isDelegate(l1, name, hca)

          return { delegatedBefore, delegatedAfter, resumed }
        }).pipe(Effect.provide(layer))

        assert.isTrue(delegatedBefore)
        assert.include(ids(resumed.plan), "undelegate")
        assert.isFalse(delegatedAfter)
      })
  )

  it.effect(
    "fails typed when the owner revokes MigrationHelper's approval between the steps of a routed migration",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped")
        const via = Hca.route()
        const plan = yield* Write.prepare(Migration.migrate({ names: name, resolver: "keep" }), { via })
          .pipe(Effect.provide(layer))
        const [first] = plan.steps
        const setUp = yield* Deferred.make<void>()
        const fiber = yield* Effect.forkChild(
          Write.send(plan, {
            via,
            onStep: (event) => {
              if (event.status === "confirmed" && event.step.id === first?.id) Deferred.doneUnsafe(setUp, Exit.void)
            }
          }).pipe(Effect.provide(layer))
        )
        yield* Deferred.await(setUp)
        yield* Fiber.interrupt(fiber)
        yield* l1.send({
          account: accounts.alice,
          to: l1.ensV1.nameWrapper.address,
          data: encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "setApprovalForAll",
            args: [l1.ensV2.migrationHelper.address, false]
          })
        })

        const error = yield* Effect.flip(Write.resume({ id: plan.id }, { via })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(
          `${error._tag}.${"reason" in error ? error.reason._tag : ""}`,
          "AuthorizationError.NotApproved"
        )
        assert.strictEqual(state.kind, "v1-wrapped")
      }),
    { meta: { cases: ["M14"] } }
  )

  // In grace the registrar reports no holder, and the HCA rejects ERC-1155 tokens: the name goes to the signer.
  it.effect(
    "migrates a name in grace through the HCA to the signer, with a renewal first",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        yield* l1.fund({ address: accounts.alice.address, tokens: { [l1.ensV2.paymentTokens.usdc]: funds } })
        const { name } = yield* l1.fixtures.byId("migration.run.grace")

        const migrated = yield* Effect.gen(function*() {
          yield* Write.send(
            Migration.migrate({ names: name, resolver: "keep", renew: { duration: Registration.years(1) } }),
            { via: Hca.route() }
          )

          return yield* Name.get({ name })
        }).pipe(Effect.provide(layer))

        assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.alice.address })
      }),
    { meta: { cases: ["T08"] } }
  )
})

type L1 = Effect.Success<ReturnType<typeof signerOn>>["l1"]

// Whether `operator` may move alice's NameWrapper tokens.
const approvedOnWrapper = (l1: L1, operator: Address) =>
  l1.use((client) =>
    client.readContract({
      address: l1.ensV1.nameWrapper.address,
      abi: Abis.v1.nameWrapper,
      functionName: "isApprovedForAll",
      args: [accounts.alice.address, operator]
    })
  )

// Whether `delegate` may write `name`'s records on PublicResolverV2 for alice.
const isDelegate = (l1: L1, name: string, delegate: Address) =>
  l1.use((client) =>
    client.readContract({
      address: l1.ensV2.publicResolver.address,
      abi: Abis.v2.publicResolver,
      functionName: "isApprovedFor",
      args: [accounts.alice.address, namehash(name), delegate]
    })
  )
