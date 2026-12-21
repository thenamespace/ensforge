import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import * as WalletError from "../../WalletError.ts"
import type { Reader } from "../rpc/reader.ts"
import { checkOffchainSigner } from "./erc7884.ts"
import type { SendOptions } from "./send.ts"
import type { Signer } from "./signer.ts"
import { capabilitiesOf, type Transport } from "./transport.ts"

/**
 * Fails a plan the wallet or its route cannot send before any step is sent, and reads what the wallet can do: atomic
 * EIP-5792 bundles and a paymaster.
 *
 * @internal
 */
export const checkSendable = Effect.fnUntraced(function*(
  transport: Transport,
  reader: Reader,
  signer: Signer,
  plan: Plan.Plan,
  options: SendOptions,
  resumed: Plan.Progress | undefined
): Effect.fn.Return<{ readonly atomic: boolean; readonly paymaster: boolean }, EnsforgeError.EnsforgeError> {
  const { context } = transport
  const { route } = options
  // Steps sent through a route are known only to that route; sending them from the wallet would run them twice.
  if (route === undefined && resumed !== undefined && Object.keys(resumed.references).length > 0) {
    return yield* new PlanError.PlanError({ reason: new PlanError.PlanRouteRequired({}), ...context })
  }

  if (options.paymaster !== undefined && (options.mode === "sequential" || route !== undefined)) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.InvalidOption({
        option: "paymaster",
        detail: "a paymaster pays for bundles, which `mode: \"sequential\"` and routes never send"
      }),
      ...context
    })
  }
  const capabilities = route === undefined && options.mode !== "sequential"
    ? yield* capabilitiesOf(transport)
    : { atomic: false, paymaster: false }
  if (options.paymaster !== undefined && !capabilities.paymaster) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({
        feature: "Paying through a paymaster (ERC-7677)",
        detail: "the wallet does not report `paymasterService` on this chain"
      }),
      ...context
    })
  }
  if (options.mode === "batch" && !capabilities.atomic) {
    return yield* new WalletError.WalletError({ reason: new WalletError.WalletBatchUnsupported({}), ...context })
  }
  const atomic = Arr.findFirst(plan.steps, (step) => step.atomic === true && step.calls.length > 1)
  if (route === undefined && !capabilities.atomic && Option.isSome(atomic)) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.WalletBatchUnsupported({
        detail: `step "${atomic.value.id}" must land as one batch, and the wallet sends no atomic EIP-5792 bundles`
      }),
      ...context
    })
  }
  // Off-chain steps are signed by the signer, routed or not: a contract account fails before any step is sent.
  const pending = plan.steps.filter((step) => resumed?.submitted[step.id] === undefined)
  yield* checkOffchainSigner(reader, signer, pending, context)

  return capabilities
})
