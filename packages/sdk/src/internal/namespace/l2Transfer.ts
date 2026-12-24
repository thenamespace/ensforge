import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, hexToBigInt } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Name from "../../Name.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import * as ResolverError from "../../ResolverError.ts"
import { nonZero, sameAddress } from "../address.ts"
import { requireL2Token, type Token } from "../approval/token.ts"
import { plannedOf } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { PlanContext } from "../write/write.ts"
import { forkContractsOf, l2Plan, l2Target, requireControl } from "./l2Write.ts"

const refuse = (reader: Reader, option: string, detail: string) =>
  new ConfigError.ConfigError({
    reason: new ConfigError.UnsupportedOnDeployment({ feature: `\`${option}\` on L2 names`, detail }),
    ...reader.context
  })

// ERC-721's rules: the holder, its operator, or the token's approved address moves it (and reclaims a Basename).
const requireTokenControl = Effect.fnUntraced(function*(
  reader: Reader,
  token: Token,
  holder: Address | null,
  account: Address
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  if (sameAddress(holder, account)) return

  const contract = { address: token.contract, abi: Abis.shared.erc721, contractKind: token.contractKind } as const
  const [operator, approved] = holder === null ? [false, null] : yield* Effect.all([
    readContract(reader, { ...contract, functionName: "isApprovedForAll", args: [holder, account] }),
    readContract(reader, { ...contract, functionName: "getApproved", args: [token.tokenId] })
  ], { concurrency: "unbounded" })
  if (operator || sameAddress(approved, account)) return

  return yield* new AuthorizationError.AuthorizationError({
    reason: new AuthorizationError.NotOwner(holder === null ? {} : { owner: holder }),
    ...reader.context,
    account,
    contract: token.contract
  })
})

/**
 * Plans moving a name in an L2 namespace to `to` on its L2, or `null` for a name in no L2 namespace:
 *
 * - A Basenames second-level name moves its BaseRegistrar token; with `role: "owner"` the holder first reclaims the
 *   registry record for `to`, as on ENS's `.eth` registrar.
 * - A Basenames subname is a registry record: `setOwner`.
 * - A Linea name moves its NameWrapper token, unless it burned `cannotTransfer`.
 * - A Celonames, Durin or Namespace name moves its registry's ERC-721 token, whose id is the name's namehash.
 *
 * `setEthAddress` writes `to` as the name's ETH address on its resolver first. The ENSv2 options fail with
 * `ConfigError` (`UnsupportedOnDeployment`).
 *
 * @internal
 */
export const transferPlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  to: Address,
  options: Pick<Name.transfer.Options, "role" | "unsafe" | "delegates" | "setEthAddress" | "records">
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const target = yield* l2Target(reader, parts)
  if (target === null) return null

  const l2 = target.reader
  const fork = forkContractsOf(target)
  if (options.unsafe !== undefined && options.unsafe !== "auto") {
    return yield* refuse(l2, "unsafe", "it chooses between ENSv2's transfers")
  }
  if (options.delegates === "revoke") return yield* refuse(l2, "delegates", "ENSv2 roles do not exist there")
  if (options.records === "handover") return yield* refuse(l2, "records", "ENSv2 resolver roles do not exist there")

  const role = options.role ?? "owner"
  const signer = context.account
  const basenames = reader.ens.deployment.namespaces?.basenames?.contracts
  const secondLevel = parts.name === `${parts.label}.${target.location.parent}`
  const alreadyHeld = new InputError.InputError({
    reason: new InputError.InvalidArgument({ argument: "to", input: to, detail: "the name already belongs to it" }),
    ...l2.context
  })

  const registrant = new NameError.NameError({
    reason: new NameError.UnsupportedProtocol({
      operation: "Name.transfer with `role: \"registrant\"`",
      detail: "only a Basenames second-level name has a registrant apart from its owner"
    }),
    ...l2.context
  })

  let calls: ReadonlyArray<Plan.Call>
  if (fork === null) {
    if (role === "registrant") return yield* registrant
    const token = yield* Effect.fromResult(requireL2Token(l2, target.location, parts))
    const holder = target.state.owner
    if (signer !== undefined) yield* requireTokenControl(l2, token, holder, signer)

    calls = holder === null || sameAddress(holder, to) ? [] : [{
      to: token.contract,
      data: encodeFunctionData({
        abi: Abis.shared.erc721,
        functionName: "safeTransferFrom",
        args: [holder, to, token.tokenId]
      }),
      value: BigInt(0)
    }]
  } else if (fork.nameWrapper === undefined && secondLevel && basenames !== undefined) {
    const token: Token = {
      contract: basenames.baseRegistrar,
      tokenId: hexToBigInt(parts.labelhash),
      contractKind: "registrar"
    }
    const holder = target.state.owner
    if (signer !== undefined) yield* requireTokenControl(l2, token, holder, signer)
    const manager = nonZero(
      yield* readContract(l2, {
        address: fork.registry,
        abi: Abis.v1.ensRegistry,
        functionName: "owner",
        args: [parts.node],
        contractKind: "registry"
      })
    )

    // Only the token's holder may point the registry record at `to`, so the reclaim goes before the token moves.
    const planned = yield* plannedOf(l2, parts, [basenames.baseRegistrar])
    const reclaim = role === "owner" && !sameAddress(planned.owner ?? manager, to)
      ? [V1Calls.registrarReclaim(basenames.baseRegistrar, parts.labelhash, to)]
      : []
    const move = holder === null || sameAddress(holder, to)
      ? []
      : [V1Calls.registrarTransfer(basenames.baseRegistrar, holder, to, parts.labelhash)]
    calls = [...reclaim, ...move]
  } else {
    if (role === "registrant") return yield* registrant
    if (signer !== undefined) yield* requireControl(l2, fork, parts, signer, "cannotTransfer")

    const holder = target.state.owner
    calls = sameAddress(holder, to)
      ? []
      : fork.nameWrapper !== undefined && holder !== null
      ? [V1Calls.safeTransferFrom(fork.nameWrapper, holder, to, parts.node)]
      : [V1Calls.setOwner(fork.registry, parts.node, to)]
  }
  if (calls.length === 0) return yield* alreadyHeld

  // The recipient's address is written first, while the signer still controls the records.
  const resolver = target.state.resolver
  if (options.setEthAddress === true && resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts.name, detail: "`setEthAddress` writes to it" }),
      ...l2.context
    })
  }
  const ethAddress = options.setEthAddress === true && resolver !== null
    ? [resolverCall(resolver, yield* recordCalls(parts, { addresses: { "60": to } }, { keying: "node" }, l2.context))]
    : []

  return l2Plan(target, context, parts, [{
    id: "transfer",
    description: "Transfer name",
    calls: [...ethAddress, ...calls]
  }])
})
