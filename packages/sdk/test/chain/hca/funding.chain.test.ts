import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Hca, HcaExecutor, HcaSession, Name, Registration, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, concat, decodeFunctionData, erc20Abi } from "viem"

import { passingWaits, registrant } from "../registration/registration.test-utils.ts"
import { intentExecutor } from "./rhinestone.test-utils.ts"

const duration = Registration.years(1)

// The function each call of a plan step makes on `token`, or `undefined` for calls elsewhere.
const tokenCalls = (calls: ReadonlyArray<{ readonly to: Address; readonly data: `0x${string}` }>, token: Address) =>
  calls.map((call) =>
    call.to.toLowerCase() === token.toLowerCase()
      ? decodeFunctionData({ abi: [...erc20Abi, ...Abis.shared.erc2612], data: call.data }).functionName
      : undefined
  )

DevnetTest.layer(Mainnet, { isolate: true })("HCA funding on the Mainnet devnet", (it) => {
  it.effect("moves what the HCA lacks from the owner with a transfer the owner sends first (H4)", () =>
    Effect.gen(function*() {
      const { l1, layer, signer } = yield* registrant()
      const usdc = l1.ensV2.paymentTokens.usdc
      const balanceOf = (account: Address) =>
        l1.use((client) =>
          client.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [account] })
        )
      const name = "hca-funded.eth"
      const hca = (yield* Hca.get().pipe(Effect.provide(layer))).address

      const result = yield* passingWaits((onStep) =>
        Write.send(Registration.register({ names: name, duration, paymentToken: usdc }), {
          via: Hca.route(),
          onStep
        })
      ).pipe(Effect.provide(layer))
      const transfers = result.plan.steps.filter((step) => step.from === "signer").flatMap((step) =>
        tokenCalls(step.calls, usdc)
      )
      const registered = yield* Name.get({ name }).pipe(Effect.provide(layer))

      assert.include(result.plan.warnings.map((warning) => warning.code), "HCA_FUNDING")
      assert.include(transfers, "transfer")
      assert.isTrue(registered.expiry !== null)
      assert.strictEqual(yield* balanceOf(hca), 0n)
      assert.isTrue((yield* balanceOf(signer.address)) > 0n)
    }))

  it.effect("pulls the shortfall with a permit the owner signed, opening the first session execution (H4)", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const usdc = l1.ensV2.paymentTokens.usdc
      const now = yield* ChainClock.now(Mainnet)
      const session = yield* HcaSession.authorize({
        sessionKey: Accounts.bob.address,
        validUntil: Number(now) + 3600
      })
        .pipe(Effect.provide(layer))
      const via = Hca.route({ executors: [intentExecutor(l1, { sessionKey: Accounts.bob })], session })
      const write = Registration.register({ names: "hca-session-funded.eth", duration, paymentToken: usdc })

      const plan = yield* Write.prepare(write, { via }).pipe(Effect.provide(layer))
      const first = plan.steps.find((step) => step.from === undefined)
      yield* passingWaits((onStep) => Write.send(plan, { via, onStep })).pipe(Effect.provide(layer))
      const registered = yield* Name.get({ name: "hca-session-funded.eth" }).pipe(Effect.provide(layer))

      assert.include(plan.warnings.map((warning) => warning.code), "HCA_FUNDING")
      // A routed step holds the HCA's execution; its inner calls are what the session runs.
      const execution = decodeFunctionData({ abi: Abis.v2.standaloneSingleOwnerHca, data: first!.calls.at(-1)!.data })
      const inner = execution.functionName === "executeByOwner"
        ? execution.args[0].map((call) => ({ to: call.target, data: call.callData }))
        : []
      assert.deepStrictEqual(tokenCalls(inner, usdc).slice(0, 2), ["permit", "transferFrom"])
      assert.isTrue(registered.expiry !== null)
    }))

  // Mainnet's DAI: `nonces`, but no EIP-2612 `permit`. This code reverts on that selector and keeps the token's rest.
  it.effect("transfers the shortfall of a token without an EIP-2612 permit, also when the executor sends", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()
      const { dai } = l1.ensV2.paymentTokens
      const token: Address = "0x00000000000000000000000000000000000da100"
      const code = yield* l1.use((client) => client.getCode({ address: dai }))
      yield* l1.use((client) => client.setCode({ address: token, bytecode: code ?? "0x" }))
      yield* l1.use((client) =>
        client.setCode({
          address: dai,
          bytecode: concat([
            "0x60003560e01c63d505accf146045573660006000376000600036600073",
            token,
            "0x5af43d600060003e6040573d6000fd5b3d6000f35b60006000fd"
          ])
        })
      )
      const via = Hca.route({
        executors: [HcaExecutor.bundler({ url: l1.aa.bundler.url, paymaster: l1.aa.paymaster.url })]
      })
      const name = "hca-funded-dai.eth"

      const result = yield* passingWaits((onStep) =>
        Write.send(Registration.register({ names: name, duration, paymentToken: dai }), { via, onStep })
      ).pipe(Effect.provide(layer))
      const transfers = result.plan.steps.filter((step) => step.from === "signer").flatMap((step) =>
        tokenCalls(step.calls, dai)
      )
      const registered = yield* Name.get({ name }).pipe(Effect.provide(layer))

      assert.include(transfers, "transfer")
      assert.isTrue(registered.expiry !== null)
    }))

  it.effect("fails with InsufficientTokenBalance when the HCA lacks tokens and funding is none", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* registrant()

      const error = yield* Effect.flip(
        Write.prepare(
          Registration.register({ names: "hca-unfunded.eth", duration, paymentToken: l1.ensV2.paymentTokens.usdc }),
          {
            via: Hca.route({ funding: "none" })
          }
        )
      ).pipe(Effect.provide(layer))

      assert.strictEqual(error._tag, "WalletError")
      assert.strictEqual(error.reason._tag, "InsufficientTokenBalance")
    }))
})
