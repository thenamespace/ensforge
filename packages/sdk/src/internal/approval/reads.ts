import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as Approval from "../../Approval.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as ResolverError from "../../ResolverError.ts"
import { nonZero, requireAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import { parts as toParts } from "../name/parts.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { approvalContract, nameOperatorTarget } from "./contract.ts"
import { delegatesOf } from "./delegate.ts"
import { ensToken, requireL2Token } from "./token.ts"

/** @internal */
export const getOperator = Effect.fn("Approval.getOperator")(function*(
  ens: Ensforge.Ensforge,
  options: Approval.getOperator.Parameters
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const context = { operation: "Approval.getOperator", ensName: options.name }
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const owner = yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
  const operator = yield* Effect.fromResult(requireAddress(options.operator, "operator", reader.context))

  const target = options.name === undefined
    ? yield* Effect.fromResult(approvalContract(reader, options.contract))
    : yield* nameOperatorTarget(reader, yield* load(reader, yield* Effect.fromResult(toParts(options.name, context))))

  // `isApprovedForAll(owner, operator)` has one selector on every ENS registry, the NameWrapper and ERC-721.
  return yield* readContract(target.reader, {
    address: target.contract,
    abi: Abis.shared.erc1155,
    functionName: "isApprovedForAll",
    args: [owner, operator],
    contractKind: target.contractKind
  })
})

/** @internal */
export const getToken = Effect.fn("Approval.getToken")(function*(
  ens: Ensforge.Ensforge,
  options: Approval.getToken.Parameters
): Effect.fn.Return<Address | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Approval.getToken", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  const loaded = yield* load(reader, parts)
  const location = loaded.kind === "available" ? yield* l2LocationOf(reader, parts) : null
  // A name no registry holds and no L2 serves has no token, so no approval.
  if (loaded.kind === "available" && location === null) return null

  const l2 = location === null ? null : yield* Effect.fromResult(Reader.on(reader, location.chainId))
  const token = l2 === null || location === null
    ? yield* Effect.fromResult(ensToken(reader, loaded))
    : yield* Effect.fromResult(requireL2Token(l2, location, parts))
  // An expired or burned token reverts on `getApproved`: it has no approval then.
  const approved = yield* readContractOrUndefined(l2 ?? reader, {
    address: token.contract,
    abi: Abis.shared.erc721,
    functionName: "getApproved",
    args: [token.tokenId],
    contractKind: token.contractKind
  })

  return nonZero(approved)
})

/** @internal */
export const getDelegate = Effect.fn("Approval.getDelegate")(function*(
  ens: Ensforge.Ensforge,
  options: Approval.getDelegate.Parameters
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const context = { operation: "Approval.getDelegate", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const delegate = yield* Effect.fromResult(requireAddress(options.delegate, "delegate", reader.context))
  const requested = options.owner === undefined
    ? undefined
    : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))

  const delegates = yield* delegatesOf(reader, yield* load(reader, parts))
  if (delegates.resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
      ...delegates.reader.context
    })
  }
  const owner = requested ?? delegates.owner
  if (owner === null) return false

  // A resolver without delegates, such as a PermissionedResolver, reverts: it has no delegate.
  const approved = yield* readContractOrUndefined(delegates.reader, {
    address: delegates.resolver,
    abi: Abis.v1.publicResolver,
    functionName: "isApprovedFor",
    args: [owner, parts.node, delegate],
    contractKind: "resolver"
  })

  return approved === true
})
