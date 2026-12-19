import { assert, describe, it } from "@effect/vitest"
import { ChainError, EnsforgeError, GatewayError, NameError, RegistrationError, WalletError } from "@ensforge/sdk"
import * as Effect from "effect/Effect"

import manifest from "../../../package.json" with { type: "json" }

describe("error families", () => {
  it("exposes the reason's code, hint, retryability and summary on the family", () => {
    const error = new ChainError.ChainError({ reason: new ChainError.RpcTimeout({ method: "eth_call" }) })

    assert.strictEqual(error._tag, "ChainError")
    assert.strictEqual(error.name, "ChainError")
    assert.strictEqual(error.code, "RPC_TIMEOUT")
    assert.isTrue(error.isRetryable)
    assert.strictEqual(error.hint, "Retry, or raise the transport's `timeout`.")
    assert.strictEqual(error.shortMessage, "The RPC request timed out")
    assert.strictEqual(error.cause, error.reason)
  })

  it("appends a reason's detail to its summary", () => {
    const reason = new RegistrationError.CommitmentTooOld({ detail: "it expired 3 hours ago" })

    assert.strictEqual(reason.message, "The registration commitment has expired: it expired 3 hours ago")
  })

  it("lists the hint, code, context, docs page and version under the summary, in that order", () => {
    const error = new NameError.NameError({
      reason: new NameError.NameExpired({}),
      operation: "Record.set",
      ensName: "nick.eth",
      chainId: 1
    })

    assert.deepStrictEqual(error.metaMessages, [
      "Hint: Renew the name during its grace period, or register it again after.",
      "Code: NAME_EXPIRED",
      "Operation: Record.set",
      "Name: nick.eth",
      "Chain: 1",
      "Docs: https://ensforge.com/errors/NAME_EXPIRED",
      `Version: @ensforge/sdk@${manifest.version}`
    ])
    assert.strictEqual(error.docsPath, "/errors/NAME_EXPIRED")
    assert.strictEqual(error.message, ["The name has expired", "", ...error.metaMessages].join("\n"))
  })

  it("shows the cause's message with URLs redacted", () => {
    const cause = Object.assign(new Error("HTTP request failed.\n\nURL: https://rpc.example/v2/sk_0123456789abcdef"), {
      shortMessage: "HTTP request failed. URL: https://rpc.example/v2/sk_0123456789abcdef?key=1"
    })
    const error = new GatewayError.GatewayError({ reason: new GatewayError.GatewayRequestFailed({ cause }) })

    assert.strictEqual(error.details, "HTTP request failed. URL: https://rpc.example/v2/***")
    assert.include(error.message, "Details: HTTP request failed. URL: https://rpc.example/v2/***")
  })

  it("recognises every family across package copies by its marker, not its class", () => {
    const error = new WalletError.WalletError({ reason: new WalletError.UserRejected({}) })
    const copy = { ...error, [EnsforgeError.TypeId]: EnsforgeError.TypeId }

    assert.isTrue(EnsforgeError.isEnsforgeError(error))
    assert.isTrue(WalletError.isWalletError(error))
    assert.isFalse(ChainError.isChainError(error))
    assert.isTrue(EnsforgeError.isEnsforgeError(copy))
    assert.isFalse(EnsforgeError.isEnsforgeError(new Error("boom")))
  })

  it.effect("narrows on the reason with Effect.catchReason", () =>
    Effect.gen(function*() {
      const failing = Effect.fail(
        new ChainError.ChainError({ reason: new ChainError.RateLimited({ url: "https://rpc.example" }) })
      )

      const url = yield* failing.pipe(
        Effect.catchReason("ChainError", "RateLimited", (reason) => Effect.succeed(reason.url))
      )

      assert.strictEqual(url, "https://rpc.example")
    }))
})
