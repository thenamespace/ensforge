import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The contracts `.eth` registration and renewal use.
 *
 * @internal
 */
export interface RegistrationContracts {
  readonly v2: Deployments.V2
  /** ENSv2's ETHRegistrar: registers every new name and renews ENSv2 names. */
  readonly registrar: Address
  /** The ENSv2 registry of `.eth` second-level names. */
  readonly ethRegistry: Address
  /** ETHRenewerV1: renews names still on ENSv1. */
  readonly renewer: Address
  /** The registrar's rent price oracle at the read's block. Its owner can replace it, so it is read, never cached. */
  readonly oracle: Address
  readonly paymentTokens: Deployments.V2PaymentTokens | undefined
}

/**
 * The deployment's ENSv2, or `UnsupportedOnDeployment`: ENSv1's controllers stopped registering at the ENSv2 launch.
 *
 * @internal
 */
export const requireV2 = (reader: Reader): Effect.Effect<Deployments.V2, ConfigError.ConfigError> => {
  const v2 = reader.ens.deployment.v2

  return v2 === undefined
    ? Effect.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({
          feature: "`.eth` registration",
          detail: "registering and renewing `.eth` names needs ENSv2"
        }),
        ...reader.context
      })
    )
    : Effect.succeed(v2)
}

/**
 * The registration contracts of the deployment, with the oracle the registrar uses at the read's block.
 *
 * @internal
 */
export const requireRegistrationContracts = Effect.fnUntraced(function*(
  reader: Reader
): Effect.fn.Return<RegistrationContracts, EnsforgeError.EnsforgeError> {
  const v2 = yield* requireV2(reader)
  const oracle = yield* readContract(reader, {
    address: v2.contracts.ethRegistrar,
    abi: Abis.v2.ethRegistrar,
    functionName: "rentPriceOracle",
    contractKind: "registrar"
  })

  return {
    v2,
    registrar: v2.contracts.ethRegistrar,
    ethRegistry: v2.contracts.ethRegistry,
    renewer: v2.migration.ethRenewerV1,
    oracle,
    paymentTokens: v2.paymentTokens
  }
})
