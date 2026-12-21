import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Name, Registration, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { mockErc20Abi } from "devnet/modules/tokens"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Abi, type Address, decodeFunctionData, encodeFunctionData, erc20Abi, isAddressEqual } from "viem"

import blacklistToken from "@ensforge/testing/artifacts/mocks/MockERC20Blacklist.json" with { type: "json" }
import { mainnetClient } from "../reads/reads.test-utils.ts"
import { expiryOf, funds, passingWaits, registrant } from "./registration.test-utils.ts"

const duration = Registration.years(1)

DevnetTest.layer(Mainnet)("Registration payments on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "pays a price that rose by less than the 2% headroom, and quotes past blocks at their own price",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const usdc = l1.ensV2.paymentTokens.usdc
          const balance = l1.use((client) =>
            client.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [signer.address] })
          )
          const name = "price-drift.eth"
          const quote = yield* Registration.getPrice({ name, duration }).pipe(Effect.provide(layer))
          const plan = yield* Write.prepare(Registration.register({ names: name, duration })).pipe(
            Effect.provide(layer)
          )
          const quotedAt = yield* l1.use((client) => client.getBlockNumber())
          // USDC's ratio is 1 / 10^6: this raises every USDC price by 1%.
          yield* setRatio(usdc, 101n, 100n * 10n ** 6n)
          const before = yield* balance

          yield* passingWaits((onStep) => Write.send(plan, { onStep })).pipe(Effect.provide(layer))
          const past = yield* Registration.getPrice({ name: "unsold-drift.eth", duration, blockNumber: quotedAt })
            .pipe(Effect.provide(layer))
          const later = yield* Registration.getPrice({ name: "unsold-drift.eth", duration }).pipe(Effect.provide(layer))
          const paid = before - (yield* balance)

          assert.isTrue(paid > quote.total)
          assert.isTrue(paid <= quote.total + quote.total / 50n)
          assert.strictEqual(past.total, quote.total)
          assert.strictEqual(later.total, paid)
        }),
      { meta: { cases: ["G15"] } }
    )

    it.effect(
      "prices the premium of a name past its grace period, now and as it decays, and none before its release",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* registrant()
          const fixture = yield* l1.fixtures.byId("registration.v2-premium")
          const expiry = yield* expiryOf(fixture.name).pipe(Effect.provide(layer))
          const { gracePeriod } = yield* Registration.getParameters().pipe(Effect.provide(layer))
          const { timestamp } = yield* l1.use((client) => client.getBlock())
          const priceAt = (at?: bigint) =>
            Registration.getPrice({ name: fixture.name, duration, at }).pipe(
              Effect.map((price) => price.premium),
              Effect.provide(layer)
            )

          const live = yield* priceAt()
          const now = yield* priceAt(timestamp)
          const unreleased = yield* priceAt(expiry + gracePeriod - 1n)
          const released = yield* priceAt(expiry + gracePeriod)
          const decayed = yield* priceAt(expiry + gracePeriod + 21n * 86_400n)
          const taken = yield* Effect.forEach(["v2.registered", "v2.grace", "v1.unwrapped"] as const, (id) =>
            Effect.flatMap(l1.fixtures.byId(id), ({ name }) =>
              Registration.getPrice({ name, duration }).pipe(
                Effect.map((price) =>
                  price.premium
                ),
                Effect.provide(layer)
              )))

          assert.isTrue(live > 0n)
          assert.strictEqual(now, live)
          assert.strictEqual(unreleased, 0n)
          assert.isTrue(released > live)
          assert.strictEqual(decayed, 0n)
          assert.deepStrictEqual(taken, [0n, 0n, 0n])
        }),
      { meta: { cases: ["G14", "G31"] } }
    )

    it.effect(
      "approves, with headroom, only when the allowance is short of the price",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const usdc = l1.ensV2.paymentTokens.usdc
          const name = "allowance.eth"
          const quote = yield* Registration.getPrice({ name, duration }).pipe(Effect.provide(layer))
          const approvalsWith = (allowance: bigint) =>
            l1.send({
              account: signer,
              to: usdc,
              data: encodeFunctionData({
                abi: erc20Abi,
                functionName: "approve",
                args: [l1.ensV2.ethRegistrar.address, allowance]
              })
            }).pipe(
              Effect.andThen(Write.prepare(Registration.register({ names: name, duration }))),
              Effect.map((plan) =>
                plan.steps.flatMap((step) => step.calls).filter((call) => isAddressEqual(call.to, usdc))
              ),
              Effect.provide(layer)
            )

          const exact = yield* approvalsWith(quote.total)
          const short = yield* approvalsWith(quote.total - 1n)

          assert.deepStrictEqual(exact, [])
          assert.deepStrictEqual(short.map((call) => decodeFunctionData({ abi: erc20Abi, data: call.data }).args), [[
            l1.ensV2.ethRegistrar.address,
            quote.total + quote.total / 50n
          ]])
        }),
      { meta: { cases: ["G17"] } }
    )

    it.effect(
      "pays with a token that returns nothing, and refuses a token that returns false or a blacklisted payer before the commit",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const { blacklist, falseReturn, voidReturn } = l1.mocks.tokens
          yield* Effect.forEach([blacklist.address, falseReturn.address, voidReturn.address], (token) =>
            Effect.andThen(
              setRatio(token, 10n ** 6n, 1n),
              l1.send({
                account: Accounts.owner,
                to: token,
                data: encodeFunctionData({ abi: mockErc20Abi, functionName: "mint", args: [signer.address, funds] })
              })
            ))
          yield* l1.send({
            account: Accounts.owner,
            to: blacklist.address,
            data: encodeFunctionData({
              abi: blacklistToken.abi as Abi,
              functionName: "setBlacklisted",
              args: [signer.address, true]
            })
          })
          const nonce = yield* l1.use((client) => client.getTransactionCount({ address: signer.address }))
          const register = (names: string, paymentToken: Address) =>
            Write.send(Registration.register({ names, duration, paymentToken })).pipe(Effect.provide(layer))

          const refusals = yield* Effect.forEach(
            [
              ["false-return.eth", falseReturn.address],
              ["blacklisted.eth", blacklist.address]
            ] as const,
            ([names, token]) =>
              Effect.flip(register(names, token)).pipe(Effect.map((error) => [error._tag, error.reason._tag]))
          )
          const after = yield* l1.use((client) => client.getTransactionCount({ address: signer.address }))
          yield* passingWaits((onStep) =>
            Write.send(
              Registration.register({ names: "void-return.eth", duration, paymentToken: voidReturn.address }),
              {
                onStep
              }
            )
          ).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name: "void-return.eth" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(refusals, [["ChainError", "ContractReverted"], ["ChainError", "ContractReverted"]])
          assert.strictEqual(after, nonce)
          assert.strictEqual(state.owner, signer.address)
        }),
      { meta: { cases: ["G16"] } }
    )

    it.effect(
      "refuses a payment token the oracle no longer accepts",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* registrant()
          const options = { name: "removed-token.eth", duration }
          yield* setRatio(l1.ensV2.paymentTokens.usdc, 0n, 0n)

          const price = yield* Effect.flip(Registration.getPrice(options)).pipe(Effect.provide(layer))
          const register = yield* Effect.flip(Write.prepare(Registration.register({ names: options.name, duration })))
            .pipe(Effect.provide(layer))

          assert.deepStrictEqual([price.reason._tag, register.reason._tag], [
            "PaymentTokenUnsupported",
            "PaymentTokenUnsupported"
          ])
        }),
      { meta: { cases: ["G28"] } }
    )

    it.effect(
      "refuses a duration under 28 days before anything is sent",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const options = { name: "too-short.eth", duration: Registration.days(27) }

          const price = yield* Effect.flip(Registration.getPrice(options)).pipe(Effect.provide(layer))
          const register = yield* Effect.flip(
            Write.prepare(Registration.register({ names: options.name, duration: options.duration }))
          ).pipe(Effect.provide(layer))

          assert.deepStrictEqual([price.reason._tag, register.reason._tag], ["DurationTooShort", "DurationTooShort"])
        }),
      { meta: { cases: ["G09"] } }
    )
  })

  // The devnet's oracle charges $8 a year for five code points or more, as 253,679 units of 10^-12 dollars a
  // second, less 12.5% from two years, 31.25% from three and 43.75% from six. A DAI unit is 10^-18 dollars and a
  // USDC unit 10^-6, rounded up.
  it.effect(
    "quotes the oracle's duration discounts exactly, and rounds USDC amounts up",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const { name: renewed } = yield* l1.fixtures.byId("v2.registered")
        const quotes = yield* Effect.forEach([1, 2, 3, 6], (years) =>
          Effect.all([
            Registration.getPrice({ name: "tier-check.eth", duration: Registration.years(years), paymentToken: "dai" }),
            Registration.getPrice({
              name: "tier-check.eth",
              duration: Registration.years(years),
              paymentToken: "usdc"
            }),
            Registration.getRenewalPrice({ names: renewed, duration: Registration.years(years), paymentToken: "usdc" })
          ]).pipe(Effect.map(([dai, usdc, renewal]) => [dai.total, usdc.total, renewal.total]))).pipe(
            Effect.provide(layer)
          )

        assert.deepStrictEqual(quotes, [
          [8_000_020_944_000_000_000n, 8_000_021n, 8_000_021n],
          [14_000_036_652_000_000_000n, 14_000_037n, 14_000_037n],
          [16_500_043_197_000_000_000n, 16_500_044n, 16_500_044n],
          [27_000_070_686_000_000_000n, 27_000_071n, 27_000_071n]
        ])
      }),
    { meta: { cases: ["G26", "G27"] } }
  )
})

// Sets a payment token's price ratio as the oracle's owner; `0, 0` removes the token.
const setRatio = Effect.fnUntraced(function*(token: Address, numer: bigint, denom: bigint) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")

  yield* l1.send({
    account: Accounts.owner,
    to: l1.ensV2.rentPriceOracle.address,
    data: encodeFunctionData({
      abi: Abis.v2.standardRentPriceOracle,
      functionName: "updatePaymentToken",
      args: [token, numer, denom]
    })
  })
})
