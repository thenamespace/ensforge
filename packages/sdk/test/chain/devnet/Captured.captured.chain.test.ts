import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Devnet, type DevnetError } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { decodeErrorResult, type Hex, toHex } from "viem"
import { normalize, packetToBytes } from "viem/ens"

import { Captured } from "../../devnet/index.ts"
import { recordedGateways } from "../captured.test-utils.ts"

// The Universal Resolver wraps the DNS resolver's revert in `ResolverError`, as it did on the live chain when the
// recording ran.
const assertUnreachable = (reason: DevnetError.Reason, name: string) => {
  if (reason._tag !== "ContractReverted") {
    return assert.fail(`expected ContractReverted, got ${reason._tag}`)
  }

  const inner = decodeErrorResult({ abi: Abis.shared.errors, data: reason.args?.[0] as Hex })

  assert.strictEqual(reason.errorName, "ResolverError")
  assert.strictEqual(inner.errorName, "UnreachableName")
  assert.deepStrictEqual(inner.args, [toHex(packetToBytes(name))])
}

DevnetTest.layer(Captured)("Captured devnet", (it) => {
  const addressOf = Effect.fnUntraced(function*(network: "mainnet" | "sepolia", name: string) {
    const chain = yield* Devnet.chain(Captured, network)
    const deployment = network === "mainnet" ? Deployments.mainnet : Deployments.sepolia

    return yield* chain.use((client) =>
      client.getEnsAddress({
        name: normalize(name),
        universalResolverAddress: deployment.v2.contracts.universalResolver,
        strict: true
      })
    )
  })

  it.layer(recordedGateways)((it) => {
    it.effect("resolves a Basename through Basenames' L1Resolver with mainnet's code, state and gateway answer", () =>
      Effect.gen(function*() {
        const address = yield* addressOf("mainnet", "jesse.base.eth")

        assert.strictEqual(address, "0x2211d1D0020DAEA8039E46Cf1367962070d77DA9")
      }))

    it.effect("resolves a mainnet name on mainnet's state", () =>
      Effect.gen(function*() {
        const address = yield* addressOf("mainnet", "raffy.eth")

        assert.strictEqual(address, "0x51050ec063d393217B436747617aD1C2285Aeeee")
      }))

    it.effect("resolves a wrapped Sepolia name on Sepolia's state", () =>
      Effect.gen(function*() {
        const address = yield* addressOf("sepolia", "nick.eth")

        assert.strictEqual(address, "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5")
      }))

    it.effect("fails a mainnet DNS name with no ENS1 record as unreachable", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(addressOf("mainnet", "ens.domains"))

        assertUnreachable(error.reason, "ens.domains")
      }))

    it.effect("fails a Sepolia DNS name whose ENS1 proof no longer verifies as unreachable", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(addressOf("sepolia", "gregskril.com"))

        assertUnreachable(error.reason, "gregskril.com")
      }))
  })
})
