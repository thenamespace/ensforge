import { assert, layer } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Ensforge, Name, PrimaryName, Records, Registration, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { isAddressEqual, pad, zeroAddress } from "viem"
import { readContract } from "viem/actions"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, minDuration, mint, paymentTokens, register } from "./live.test-utils.ts"

const signer = accountOf("registration")
// Never funded and never minted to: what a payer without the token sees.
const broke = accountOf("registration", "second")
const registrar = Deployments.sepolia.v2.contracts.ethRegistrar

layer(liveClient("registration"), { excludeTestServices: true })("Registration on Sepolia", (it) => {
  const usdcName = () => `${label("registration", "usdc")}.eth`

  it.effect("registers a fresh ENSv2 name paid with USDC, owned by the signer", () =>
    Effect.gen(function*() {
      const name = usdcName()

      const available = yield* Registration.isAvailable({ name })
      yield* register("registration", { names: name })
      const state = yield* Name.get({ name })

      assert.isTrue(available)
      assert.strictEqual(state.owner, signer.address)
      assert.isFalse(yield* Registration.isAvailable({ name }))
    }))

  it.effect("reads the registrar's parameters and its two payment tokens", () =>
    Effect.gen(function*() {
      const parameters = yield* Registration.getParameters()

      assert.strictEqual(parameters.registrar, registrar)
      assert.strictEqual(parameters.minDuration, Registration.days(28))
      assert.strictEqual(parameters.minCommitmentAge, 60n)
      assert.isTrue(parameters.maxCommitmentAge > parameters.minCommitmentAge)
      assert.deepStrictEqual(
        parameters.paymentTokens.map((token) => [token.address, token.decimals]),
        [[paymentTokens.usdc, 6], [paymentTokens.dai, 18]]
      )
    }))

  it.effect("prices three, four and five-plus character labels in falling tiers, in USDC and DAI alike", () =>
    Effect.gen(function*() {
      const labels = ["qzx", "qzxw", label("registration", "tier")]
      const quotes = yield* Effect.forEach(labels, (label) =>
        Effect.all([
          Registration.getPrice({ name: `${label}.eth`, duration: minDuration, paymentToken: "usdc" }),
          Registration.getPrice({ name: `${label}.eth`, duration: minDuration, paymentToken: "dai" })
        ]))
      const renewal = yield* Registration.getRenewalPrice({ names: usdcName(), duration: minDuration })
      const registered = yield* Registration.getPrice({ name: usdcName(), duration: minDuration })

      const usdc = quotes.map(([usdc]) => usdc.base)
      assert.isTrue(usdc[0]! > usdc[1]! && usdc[1]! > usdc[2]!)
      // A USDC amount is the DAI amount in 6 decimals, rounded up.
      assert.deepStrictEqual(
        quotes.map(([usdc, dai]) => usdc.base * 10n ** 12n - dai.base).map((gap) => gap >= 0n && gap < 10n ** 12n),
        [true, true, true]
      )
      assert.deepStrictEqual([quotes[0]![0].token.symbol, quotes[0]![1].token.decimals], ["USDC", 18])
      assert.deepStrictEqual(
        renewal.items.map((item) => [item.name, item.route, item.amount]),
        [[usdcName(), "v2-registrar", registered.base]]
      )
    }))

  it.effect("computes the commitment the registrar computes", () =>
    Effect.gen(function*() {
      const client = yield* Ensforge.viemClient()
      const input = {
        name: `${label("registration", "commit")}.eth`,
        owner: signer.address,
        secret: pad("0x02", { size: 32 }),
        resolver: broke.address,
        duration: minDuration,
        subregistry: zeroAddress,
        referrer: "0x1234"
      } as const

      const onChain = yield* Effect.tryPromise(() =>
        readContract(client, {
          address: registrar,
          abi: Abis.v2.ethRegistrar,
          functionName: "makeCommitment",
          args: [
            label("registration", "commit"),
            input.owner,
            input.secret,
            input.subregistry,
            input.resolver,
            input.duration,
            pad(input.referrer, { size: 32 })
          ]
        })
      )

      assert.strictEqual(Registration.makeCommitmentUnsafe(input), onChain)
    }))

  it.effect(
    "commits, refuses to reveal early, then registers with DAI, records and a primary name once the commitment is ready",
    () =>
      Effect.gen(function*() {
        const name = `${label("registration", "dai")}.eth`
        const options = {
          names: name,
          duration: minDuration,
          paymentToken: "dai",
          records: { texts: { url: "https://ensforge.live" } },
          primaryName: true
        } as const
        yield* mint("dai", signer.address)
        const quote = yield* Registration.getPrice({ name, duration: minDuration, paymentToken: "dai" })

        const committed = yield* Write.send(Registration.commit(options))
        const [commitment = "0x"] = committed.value.commitments
        const pending = yield* Registration.getCommitmentStatus({
          commitment,
          blockNumber: committed.receipts.at(-1)!.blockNumber
        })
        const plan = yield* Write.prepare(Registration.register({ ...options, secret: committed.value.secret }))
        // The reveal's calls alone, sent now, without the wait the plan holds them for.
        const early = yield* Write.simulate(Write.fromCalls({ calls: plan.steps.flatMap((step) => step.calls) }))
        const registered = yield* Write.send(plan)
        const revealBlock = registered.receipts.find((receipt) =>
          receipt.to !== null && isAddressEqual(receipt.to, registrar)
        )!.blockNumber
        const ready = yield* Registration.getCommitmentStatus({ commitment, blockNumber: revealBlock - 1n })
        const used = yield* Registration.getCommitmentStatus({ commitment })
        const state = yield* Name.get({ name })
        const url = yield* Records.getText({ name, key: "url" })
        const primary = yield* PrimaryName.get({ address: signer.address })

        assert.deepStrictEqual([pending.status, pending.readyAt], ["pending", committed.value.readyAt])
        assert.strictEqual(early.steps[0]?.error?.reason._tag, "CommitmentTooNew")
        assert.strictEqual(ready.status, "ready")
        assert.strictEqual(used.status, "unknown")
        assert.deepInclude(plan.requirements[0], { kind: "balance", amount: quote.total })
        assert.strictEqual(state.owner, signer.address)
        assert.strictEqual(url, "https://ensforge.live")
        assert.strictEqual(primary, name)
      })
  )

  it.effect("renews the USDC name, moving its expiry by the duration", () =>
    Effect.gen(function*() {
      const name = usdcName()
      const before = yield* Name.get({ name })

      const renewed = yield* Write.send(Registration.renew({ names: name, duration: minDuration }))
      const after = yield* Name.get({ name })

      assert.deepStrictEqual(renewed.value.names, [{ name, expiry: before.expiry! + minDuration }])
      assert.strictEqual(after.expiry, before.expiry! + minDuration)
    }))

  it.effect("refuses a taken name, a short duration, an unsold label and a payer without tokens before sending", () =>
    Effect.gen(function*() {
      const fresh = `${label("registration", "refused")}.eth`
      const refusal = (options: Registration.RegisterOptions, account?: typeof broke) =>
        Effect.flip(Write.prepare(Registration.register(options), { account })).pipe(
          Effect.map((error) => [error._tag, error.reason._tag])
        )

      const refusals = yield* Effect.all([
        refusal({ names: usdcName(), duration: minDuration }),
        refusal({ names: fresh, duration: Registration.days(27) }),
        refusal({ names: "ab.eth", duration: minDuration }),
        refusal({ names: fresh, duration: minDuration }, broke)
      ])

      assert.deepStrictEqual(refusals, [
        ["NameError", "NameNotAvailable"],
        ["RegistrationError", "DurationTooShort"],
        ["InputError", "InvalidName"],
        ["WalletError", "InsufficientTokenBalance"]
      ])
    }))

  it.effect("counts days and years in seconds", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(
        [Registration.days(1), Registration.days(28), Registration.years(1), Registration.days(0.5)],
        [86_400n, 2_419_200n, 31_536_000n, 43_200n]
      )
    }))
})
