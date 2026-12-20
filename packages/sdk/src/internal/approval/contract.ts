import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as Approval from "../../Approval.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import { requireAddress } from "../address.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import type { Loaded } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import { requireRegistered } from "../name/write.ts"
import { on, type Reader } from "../rpc/reader.ts"
import { l2Token } from "./token.ts"

/**
 * The contract an operator approval is read or set on, and the chain it lives on (`reader`).
 *
 * @internal
 */
export interface OperatorTarget {
  readonly reader: Reader
  readonly contract: Address
  readonly contractKind: ContractKind | undefined
}

const v1Contracts = {
  registry: { field: "registry", contractKind: "registry", feature: "The ENSv1 registry" },
  registrar: { field: "baseRegistrar", contractKind: "registrar", feature: "The ENSv1 BaseRegistrar" },
  wrapper: { field: "nameWrapper", contractKind: "wrapper", feature: "The NameWrapper" }
} as const

/**
 * The address of an approval contract: one of ENSv1's by name, or any contract by address.
 *
 * @internal
 */
export const approvalContract = (
  reader: Reader,
  contract: Approval.Contract
): Result.Result<OperatorTarget, EnsforgeError.EnsforgeError> => {
  if (!Object.hasOwn(v1Contracts, contract)) {
    return Result.map(
      requireAddress(contract, "contract", reader.context),
      (address) => ({ reader, contract: address, contractKind: undefined })
    )
  }

  const { field, contractKind, feature } = v1Contracts[contract as keyof typeof v1Contracts]
  const contracts = reader.ens.deployment.v1?.contracts
  if (contracts === undefined) {
    return Result.fail(
      new ConfigError.ConfigError({ reason: new ConfigError.UnsupportedOnDeployment({ feature }), ...reader.context })
    )
  }

  return Result.succeed({ reader, contract: contracts[field], contractKind })
}

/**
 * Where an operator acts for a name's owner: the contract holding the name's token (its ENSv2 registry, the
 * NameWrapper, the `.eth` BaseRegistrar) or, for an unwrapped ENSv1 subname, the registry. A Basenames or other L2
 * name's is on its L2: its token's contract, or the Basenames registry for a subname.
 *
 * @internal
 */
export const nameOperatorTarget = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded
): Effect.fn.Return<OperatorTarget, EnsforgeError.EnsforgeError> {
  const { state, data: { parts } } = loaded
  if (loaded.kind !== "available" && state.registry !== null) {
    if (state.protocol === "v2") return { reader, contract: state.registry, contractKind: "registry" }

    const which = state.wrapped ? "wrapper" : parts.isEth2ld ? "registrar" : "registry"

    return yield* Effect.fromResult(approvalContract(reader, which))
  }

  const location = yield* l2LocationOf(reader, parts)
  if (location === null) {
    yield* requireRegistered(reader, loaded)

    return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...reader.context })
  }

  const l2 = yield* Effect.fromResult(on(reader, location.chainId))
  const token = l2Token(l2, location, parts)
  if (token !== null) return { reader: l2, contract: token.contract, contractKind: token.contractKind }

  const registry = location.id === "basenames" ? reader.ens.deployment.namespaces?.basenames?.contracts.registry : null
  if (registry !== undefined && registry !== null) return { reader: l2, contract: registry, contractKind: "registry" }

  return yield* new NameError.NameError({
    reason: new NameError.NameExternal({
      chainId: location.chainId,
      detail: `the deployment knows no ${location.id} registry for the name`
    }),
    ...reader.context
  })
})
