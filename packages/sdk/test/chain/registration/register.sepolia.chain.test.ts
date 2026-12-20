import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Name, Registration, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { toDeployment } from "../../devnet/deployment.ts"
import { Sepolia } from "../../devnet/index.ts"
import { funds, passingWaits } from "./registration.test-utils.ts"

const duration = Registration.years(1)

// Sepolia's redeploy brought its own ETHRegistrar, oracle and payment tokens; ensforge's `usdc` and `dai` must be the
// tokens its oracle takes.
DevnetTest.layer(Sepolia)("Registration.register on the Sepolia devnet", (it) => {
  it.layer(DevnetTest.isolated(Sepolia), { buildPerTest: true })((it) => {
    it.effect("registers paying USDC and DAI by name, each at its quote", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Sepolia, "l1")
        const signer = yield* DevnetTest.TestAccount
        const { dai, usdc } = l1.ensV2.paymentTokens
        yield* l1.fund({ address: signer.address, tokens: { [usdc]: funds, [dai]: funds } })
        const layer = Ensforge.layer({
          chain: l1.chain,
          transports: { [l1.chainId]: http(l1.rpcUrl) },
          deployment: toDeployment(l1),
          account: signer,
          storage: Plan.memoryStorage(),
          pollingInterval: 50,
          publicRpc: false
        })
        const register = Effect.fnUntraced(function*(name: string, paymentToken: "usdc" | "dai") {
          const price = yield* Registration.getPrice({ name, duration, paymentToken })
          const result = yield* passingWaits(
            (onStep) => Write.send(Registration.register({ names: name, duration, paymentToken }), { onStep }),
            Sepolia
          )
          const state = yield* Name.get({ name })

          return { token: price.token, quoted: price.total, paid: result.value.paid, owner: state.owner }
        }, Effect.provide(layer))

        const paidInUsdc = yield* register("sepolia-usdc.eth", "usdc")
        const paidInDai = yield* register("sepolia-dai.eth", "dai")

        assert.deepInclude(paidInUsdc.token, { address: usdc, decimals: 6 })
        assert.deepInclude(paidInDai.token, { address: dai, decimals: 18 })
        assert.deepStrictEqual([paidInUsdc.paid, paidInUsdc.owner], [paidInUsdc.quoted, signer.address])
        assert.deepStrictEqual([paidInDai.paid, paidInDai.owner], [paidInDai.quoted, signer.address])
      }))
  })
})
