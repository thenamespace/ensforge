import { assert } from "@effect/vitest"
import { Name, Registration, Wrapper, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { type Address, encodeFunctionData, erc20Abi } from "viem"

import { expiryOf, registrant } from "./registration.test-utils.ts"

const duration = Registration.years(1)
const day = 86_400n

DevnetTest.layer(Mainnet, { isolate: true })("Registration.renew on the Mainnet devnet", (it) => {
  it.effect(
    "renews someone else's ENSv2 name in grace from its old expiry, paying the quote",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const { name } = yield* l1.fixtures.byId("v2.grace")
        const expiry = yield* expiryOf(name).pipe(Effect.provide(layer))
        const quote = yield* Registration.getRenewalPrice({ names: name, duration }).pipe(Effect.provide(layer))

        const result = yield* Write.send(Registration.renew({ names: name, duration })).pipe(Effect.provide(layer))
        const after = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(quote.items[0]?.route, "v2-registrar")
        assert.deepStrictEqual(result.value.names, [{ name, expiry: expiry + duration }])
        assert.strictEqual(result.value.paid, quote.total)
        assert.strictEqual(after.expiry, expiry + duration)
      }),
    { meta: { cases: ["G24", "T09", "M:A15"] } }
  )

  it.effect(
    "renews an ENSv1 name in grace through ETHRenewerV1",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const fixture = yield* l1.fixtures.byId("v1.unwrapped.grace")
        const expiry = BigInt(String(fixture.facts["expiry"]))

        const quote = yield* Registration.getRenewalPrice({ names: fixture.name, duration }).pipe(
          Effect.provide(layer)
        )
        const result = yield* Write.send(Registration.renew({ names: fixture.name, duration })).pipe(
          Effect.provide(layer)
        )
        // ETHRenewerV1 syncs the NameWrapper after every renewal; an unwrapped name must stay unwrapped.
        const [state, fuses] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Wrapper.getFuses({ name: fixture.name })
        ]).pipe(Effect.provide(layer))

        assert.strictEqual(quote.items[0]?.route, "v1-renewer")
        assert.deepStrictEqual(result.value.names, [{ name: fixture.name, expiry: expiry + duration }])
        assert.deepInclude(state, { kind: "v1-unwrapped", wrapped: false, expiry: expiry + duration })
        assert.isNull(fuses)
      }),
    { meta: { cases: ["G12", "G13", "M:A5"] } }
  )

  it.effect(
    "renews a wrapped ENSv1 name through ETHRenewerV1 on the registrar and the NameWrapper alike",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const fixture = yield* l1.fixtures.byId("v1.wrapped")
        const expiry = BigInt(String(fixture.facts["expiry"]))
        const wrapperExpiry = BigInt(String(fixture.facts["wrapperExpiry"]))

        const result = yield* Write.send(Registration.renew({ names: fixture.name, duration })).pipe(
          Effect.provide(layer)
        )
        const [state, fuses] = yield* Effect.all([
          Name.get({ name: fixture.name }),
          Wrapper.getFuses({ name: fixture.name })
        ]).pipe(Effect.provide(layer))

        assert.deepStrictEqual(result.value.names, [{ name: fixture.name, expiry: expiry + duration }])
        assert.strictEqual(state.expiry, expiry + duration)
        // The NameWrapper keeps the registrar's expiry plus the 90-day grace period, so the holder keeps the token.
        assert.strictEqual(fuses?.expiry, wrapperExpiry + duration)
        assert.strictEqual(fuses?.owner, Accounts.alice.address)
      }),
    { meta: { cases: ["G13"] } }
  )

  it.effect(
    "renews a name listed twice once",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const expiry = yield* expiryOf(name).pipe(Effect.provide(layer))

        yield* Write.send(Registration.renew({ names: [name, name], duration })).pipe(Effect.provide(layer))
        const after = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(after.expiry, expiry + duration)
      }),
    { meta: { cases: ["G10"] } }
  )

  it.effect(
    "refuses a name never registered, and one whose grace period just ended",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* registrant()
        const { name } = yield* l1.fixtures.byId("v2.grace")
        const expiry = yield* expiryOf(name).pipe(Effect.provide(layer))
        const { gracePeriod } = yield* Registration.getParameters().pipe(Effect.provide(layer))
        const refusal = (names: string) =>
          Effect.flip(Write.prepare(Registration.renew({ names, duration }))).pipe(
            Effect.map((error) => error.reason._tag),
            Effect.provide(layer)
          )

        const unregistered = yield* refusal("never-registered.eth")
        yield* ChainClock.warp(Mainnet, expiry + gracePeriod)
        const lapsed = yield* refusal(name)

        assert.deepStrictEqual([unregistered, lapsed], ["NameNotRenewable", "NameNotRenewable"])
      }),
    { meta: { cases: ["G23", "G11"] } }
  )

  it.effect("refuses a renewal that leaves a name in grace expired, or expiring within a day", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const { name } = yield* l1.fixtures.byId("v2.grace")
      const expiry = yield* expiryOf(name).pipe(Effect.provide(layer))
      const { gracePeriod } = yield* Registration.getParameters().pipe(Effect.provide(layer))
      // Expired 27.5 days: 28 more days leave it registered for half a day.
      yield* ChainClock.warp(Mainnet, expiry + gracePeriod - day / 2n)

      const error = yield* Effect.flip(
        Write.prepare(Registration.renew({ names: name, duration: Registration.days(28) }))
      )
        .pipe(Effect.provide(layer))

      assert.deepStrictEqual([error._tag, error.reason._tag], ["RegistrationError", "DurationTooShort"])
    }))

  it.effect("renews to `until` only the names short of it, and refuses when every name reaches it", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const registered = yield* l1.fixtures.byId("v2.registered")
      const grace = yield* l1.fixtures.byId("v2.grace")
      const expiry = yield* expiryOf(registered.name).pipe(Effect.provide(layer))

      const reached = yield* Effect.flip(Write.prepare(Registration.renew({ names: registered.name, until: expiry })))
        .pipe(Effect.provide(layer))
      const result = yield* Write.send(Registration.renew({ names: [registered.name, grace.name], until: expiry }))
        .pipe(Effect.provide(layer))
      const after = yield* Name.get({ name: grace.name }).pipe(Effect.provide(layer))

      assert.strictEqual(reached.reason._tag, "NameAlreadyRenewed")
      assert.deepStrictEqual(result.plan.warnings.map((warning) => warning.code), ["NAME_ALREADY_RENEWED"])
      assert.deepStrictEqual(result.value.names, [{ name: grace.name, expiry }])
      assert.strictEqual(after.expiry, expiry)
    }))

  it.effect("renews names in writes sent together, each paid once and answering with its own names", () =>
    Effect.gen(function*() {
      const { l1, layer, signer } = yield* registrant()
      const { name } = yield* l1.fixtures.byId("v2.registered")
      const { name: other } = yield* l1.fixtures.byId("v2.grace")

      yield* Effect.gen(function*() {
        const until = (yield* expiryOf(name)) + duration
        const { total } = yield* Registration.getRenewalPrice({ names: name, duration })
        const otherTotal = (yield* Registration.getRenewalPrice({ names: other, until })).total
        // An allowance left over from before covers either renewal, not both.
        yield* Write.send(Write.fromCalls({
          calls: [{
            to: l1.ensV2.paymentTokens.usdc,
            data: encodeFunctionData({
              abi: erc20Abi,
              functionName: "approve",
              args: [l1.ensV2.ethRegistrar.address, total + otherTotal - 1n]
            })
          }]
        }))
        const before = yield* usdcBalance(signer.address)

        const { plan, value } = yield* Write.send([
          Registration.renew({ names: name, duration }),
          Registration.renew({ names: [name, other], until })
        ])
        const paid = before - (yield* usdcBalance(signer.address))

        assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["NAME_ALREADY_RENEWED"])
        assert.deepStrictEqual(value, [
          { names: [{ name, expiry: until }], paid: total },
          { names: [{ name: other, expiry: until }], paid: otherTotal }
        ])
        assert.strictEqual(paid, total + otherTotal)
      }).pipe(Effect.provide(layer))
    }))

  it.effect(
    "resumes a renewal interrupted after its approval, charging once",
    () =>
      Effect.gen(function*() {
        const { l1, layer, signer } = yield* registrant()
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const expiry = yield* expiryOf(name).pipe(Effect.provide(layer))
        const before = yield* usdcBalance(signer.address)
        const plan = yield* Write.prepare(Registration.renew({ names: name, duration })).pipe(Effect.provide(layer))
        const approved = yield* Deferred.make<void>()
        const fiber = yield* Effect.forkChild(
          Write.send(plan, {
            onStep: (event) => {
              if (event.status === "confirmed" && event.step.id === "approve") {
                Deferred.doneUnsafe(approved, Exit.void)
              }
            }
          }).pipe(Effect.provide(layer))
        )
        // The wallet goes away once the approval is mined, as a cancelled smart-account prompt would.
        yield* Deferred.await(approved)
        yield* Fiber.interrupt(fiber)

        yield* Write.resume({ id: plan.id }).pipe(Effect.provide(layer))
        const after = yield* Name.get({ name }).pipe(Effect.provide(layer))
        const paid = before - (yield* usdcBalance(signer.address))
        const quote = yield* Registration.getRenewalPrice({ names: name, duration }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.steps.map((step) => step.id), ["approve", "renew"])
        assert.strictEqual(after.expiry, expiry + duration)
        assert.strictEqual(paid, quote.total)
      }),
    { meta: { cases: ["A05"] } }
  )
})

const usdcBalance = Effect.fnUntraced(function*(address: Address) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")

  return yield* l1.use((client) =>
    client.readContract({
      address: l1.ensV2.paymentTokens.usdc,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [address]
    })
  )
})
