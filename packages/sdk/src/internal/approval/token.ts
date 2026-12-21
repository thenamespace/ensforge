import * as Result from "effect/Result"
import { type Address, hexToBigInt } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import * as NameError from "../../NameError.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import type { Loaded } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import type { L2Location } from "../namespace/l2State.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The token a single-token approval (`approve`, `getApproved`) applies to. The NameWrapper is ERC-1155 with ERC-721
 * style token approvals; every other token contract is ERC-721.
 *
 * @internal
 */
export interface Token {
  readonly contract: Address
  readonly tokenId: bigint
  readonly contractKind: ContractKind
}

const noToken = (reader: Reader, detail: string) =>
  new NameError.NameError({
    reason: new NameError.UnsupportedProtocol({ operation: "single-token approvals", detail }),
    ...reader.context
  })

/**
 * The ENSv1 token of a name in ENS's registries: the NameWrapper token of a wrapped name, the BaseRegistrar token of
 * an unwrapped `.eth` second-level name. ENSv2 tokens and unwrapped subnames have no single-token approval.
 *
 * @internal
 */
export const ensToken = (
  reader: Reader,
  { state, data: { parts } }: Loaded
): Result.Result<Token, NameError.NameError | ConfigError.ConfigError> => {
  if (state.protocol === "v2") {
    return Result.fail(
      noToken(reader, "ENSv2 tokens take no single-token approval; approve an operator with `Approval.setOperator`")
    )
  }

  const contracts = reader.ens.deployment.v1?.contracts
  if (contracts === undefined) {
    return Result.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({ feature: "Single-token approvals" }),
        ...reader.context
      })
    )
  }
  if (state.wrapped) {
    return Result.succeed({
      contract: contracts.nameWrapper,
      tokenId: hexToBigInt(parts.node),
      contractKind: "wrapper"
    })
  }
  if (parts.isEth2ld) {
    return Result.succeed({
      contract: contracts.baseRegistrar,
      tokenId: hexToBigInt(parts.labelhash),
      contractKind: "registrar"
    })
  }

  return Result.fail(
    noToken(
      reader,
      "an unwrapped subname has no token; approve an operator on the registry with `Approval.setOperator`"
    )
  )
}

/**
 * The token of a name in an L2 namespace (`reader` is on its L2), or `null` for a name without one: Basenames tokens
 * are BaseRegistrar labelhashes of second-level names, Linea Names' are NameWrapper namehashes, and every other
 * family's are namehashes on its registry. A Basenames subname is a registry record of its parent.
 *
 * @internal
 */
export const l2Token = (reader: Reader, location: L2Location, parts: Parts): Token | null => {
  const namespaces = reader.ens.deployment.namespaces ?? {}

  switch (location.id) {
    case "basenames": {
      const baseRegistrar = namespaces.basenames?.contracts.baseRegistrar
      const secondLevel = parts.name === `${parts.label}.${location.parent}`

      return !secondLevel || baseRegistrar === undefined
        ? null
        : { contract: baseRegistrar, tokenId: hexToBigInt(parts.labelhash), contractKind: "registrar" }
    }
    case "linea": {
      const nameWrapper = namespaces.linea?.contracts.nameWrapper

      return nameWrapper === undefined
        ? null
        : { contract: nameWrapper, tokenId: hexToBigInt(parts.node), contractKind: "wrapper" }
    }
    default:
      return location.registry === null
        ? null
        : { contract: location.registry, tokenId: hexToBigInt(parts.node), contractKind: "registry" }
  }
}

/**
 * `l2Token`, or `NameError` (`UnsupportedProtocol`) for an L2 name without a token.
 *
 * @internal
 */
export const requireL2Token = (
  reader: Reader,
  location: L2Location,
  parts: Parts
): Result.Result<Token, NameError.NameError> => {
  const token = l2Token(reader, location, parts)

  return token === null
    ? Result.fail(
      noToken(
        reader,
        "the name has no token: a Basenames subname is a registry record; approve an operator with `Approval.setOperator`"
      )
    )
    : Result.succeed(token)
}
