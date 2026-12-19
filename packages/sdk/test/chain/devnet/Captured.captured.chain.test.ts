import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Devnet, type DevnetError } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { http, HttpResponse, passthrough } from "msw"
import { setupServer } from "msw/node"
import { decodeErrorResult, type Hex, toHex } from "viem"
import { normalize, packetToBytes } from "viem/ens"

import { Captured } from "../../devnet/index.ts"
import { type Recording, recordings } from "../../devnet/modules/captures.ts"

// The recorded gateway answers, served where the resolvers send each lookup: `GET` for a URL with `{data}`, a JSON
// `POST` of `{ data, sender }` otherwise, as EIP-3668 clients send them. The devnet's own RPC passes through.
const replay = (recording: Recording) =>
  recording.answers.flatMap(({ data, response, sender, urls }) =>
    urls.map((url) =>
      url.includes("{data}")
        ? http.get(
          url.replace("{sender}", sender.toLowerCase()).replace("{data}", data),
          () => HttpResponse.json({ data: response })
        )
        // oxlint-disable-next-line effecttsgo/async-function
        : http.post(url, async ({ request }) => {
          const body = (await request.clone().json()) as { readonly data?: string; readonly sender?: string }

          return body.data === data && body.sender?.toLowerCase() === sender.toLowerCase()
            ? HttpResponse.json({ data: response })
            : undefined
        })
    )
  )

const gateways = setupServer(
  http.all(/^http:\/\/127\.0\.0\.1[:/]/u, () => passthrough()),
  ...replay(recordings.mainnet),
  ...replay(recordings.sepolia)
)
const recordedGateways = Layer.effectDiscard(
  Effect.acquireRelease(
    Effect.sync(() => gateways.listen({ onUnhandledFrame: "error" })),
    () => Effect.sync(() => gateways.close())
  )
)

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

    it.effect("fails a Sepolia DNS name with no ENS1 record as unreachable", () =>
      Effect.gen(function*() {
        const error = yield* Effect.flip(addressOf("sepolia", "gregskril.com"))

        assertUnreachable(error.reason, "gregskril.com")
      }))
  })
})
