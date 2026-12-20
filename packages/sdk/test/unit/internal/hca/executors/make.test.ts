import { assert, describe, it } from "@effect/vitest"
import { HcaExecutor, PlanError } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { membersOf } from "@ensforge/sdk/internal/hca/executors/make"
import { context } from "@ensforge/sdk/internal/write/route"
import * as Effect from "effect/Effect"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const layer = Ensforge.layer({ chain: mainnet, account: signer })
const request = {
  chainId: 1,
  hca: signer.address,
  owner: signer.address,
  deployed: true,
  calls: [],
  description: "test"
}

describe("HcaExecutor.make", () => {
  it.effect("turns a foreign rejection into HcaExecutionFailed, and passes an ensforge error through", () =>
    Effect.gen(function*() {
      const ens = yield* Ensforge.Ensforge
      const viaContext = yield* context(ens, 1, signer.address)
      const boom = new Error("relayer down")
      const stale = new PlanError.PlanError({ reason: new PlanError.PlanStale({}) })
      const send = (rejection: unknown) =>
        membersOf(HcaExecutor.make({
          id: "relayer",
          capabilities: { sessions: false, sponsorship: false, deploys: false },
          send: () => Promise.reject(rejection)
        })).send?.(request, viaContext, ens) ?? Effect.die("no send")

      const foreign = yield* Effect.flip(send(boom))
      const passed = yield* Effect.flip(send(stale))

      assert.deepInclude(foreign, { _tag: "HcaError", code: "HCA_EXECUTION_FAILED", chainId: 1 })
      assert.deepInclude(foreign.reason, { executor: "relayer", cause: boom })
      assert.strictEqual(passed, stale)
    }).pipe(Effect.provide(layer)))
})
