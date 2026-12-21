import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, zeroAddress } from "viem"

import type * as Approval from "../../Approval.ts"
import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import * as ResolverError from "../../ResolverError.ts"
import type * as Write from "../../Write.ts"
import { requireAddress, sameAddress } from "../address.ts"
import { loadTarget, requireHeld } from "../name/managerPlans.ts"
import { requireRegistered } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite } from "../write/write.ts"
import { approvalContract, nameOperatorTarget } from "./contract.ts"
import { delegatesOf } from "./delegate.ts"
import { ensToken, requireL2Token } from "./token.ts"

const onePlan = (
  reader: Reader,
  account: Address | undefined,
  description: string,
  call: Plan.Call,
  names: ReadonlyArray<string>
): Plan.Plan =>
  makePlan({
    operation: reader.context.operation ?? "",
    chainId: reader.chainId,
    account,
    steps: [{ id: "approval", description, calls: [call] }],
    touches: { names, addresses: [] }
  })

/** @internal */
export const setOperator = (options: Approval.setOperator.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Approval.setOperator"
  const contractKind = options.contract === "registry" || options.contract === "registrar"
      || options.contract === "wrapper"
    ? options.contract
    : undefined

  return makeWrite({
    options,
    operation,
    contractKind,
    plan: Effect.fnUntraced(function*(context) {
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: options.name } }
      const operator = yield* Effect.fromResult(requireAddress(options.operator, "operator", reader.context))

      const target = options.name === undefined
        ? yield* Effect.fromResult(approvalContract(reader, options.contract))
        : yield* Effect.flatMap(
          loadTarget(context, options.name, operation),
          (named) => nameOperatorTarget(named.reader, named.loaded)
        )

      // `setApprovalForAll(operator, approved)` has one selector on every ENS registry, the NameWrapper and ERC-721.
      return onePlan(
        target.reader,
        context.account,
        options.approved ? "Approve operator" : "Revoke operator",
        {
          to: target.contract,
          data: encodeFunctionData({
            abi: Abis.shared.erc1155,
            functionName: "setApprovalForAll",
            args: [operator, options.approved]
          }),
          value: BigInt(0)
        },
        []
      )
    }),
    value: () => undefined
  })
}

/** @internal */
export const setToken = (options: Approval.setToken.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Approval.setToken"

  return makeWrite({
    options,
    operation,
    explain: [permissionExplainer(options.name, ["approve"])],
    plan: Effect.fnUntraced(function*(context) {
      const { reader, loaded, parts } = yield* loadTarget(context, options.name, operation)
      const to = options.to === null
        ? zeroAddress
        : yield* Effect.fromResult(requireAddress(options.to, "to", reader.context))

      // A name in an L2 namespace has its token approved on its L2.
      if (loaded.kind === "available") {
        const { l2Target, forkContractsOf, requireControl } = yield* Effect.promise(() =>
          import("../namespace/l2Write.ts")
        )
        const l2 = yield* l2Target(reader, parts)
        if (l2 !== null) {
          const fork = forkContractsOf(l2)
          const token = yield* Effect.fromResult(requireL2Token(l2.reader, l2.location, parts))
          const sender = context.account
          if (sender !== undefined && fork?.nameWrapper !== undefined) {
            yield* requireControl(l2.reader, fork, parts, sender, "cannotApprove")
          } else if (sender !== undefined && !sameAddress(l2.state.owner, sender)) {
            // ERC-721's `approve` takes the token's holder or its operator.
            const operator = l2.state.owner !== null && (yield* readContract(l2.reader, {
              address: token.contract,
              abi: Abis.shared.erc721,
              functionName: "isApprovedForAll",
              args: [l2.state.owner, sender],
              contractKind: token.contractKind
            }))
            if (!operator) {
              return yield* new AuthorizationError.AuthorizationError({
                reason: new AuthorizationError.NotOwner(l2.state.owner === null ? {} : { owner: l2.state.owner }),
                ...l2.reader.context,
                account: sender,
                contract: token.contract
              })
            }
          }

          return onePlan(l2.reader, context.account, options.to === null ? "Clear token approval" : "Approve token", {
            to: token.contract,
            data: encodeFunctionData({ abi: Abis.shared.erc721, functionName: "approve", args: [to, token.tokenId] }),
            value: BigInt(0)
          }, [parts.name])
        }
      }

      yield* requireHeld(reader, loaded)
      const token = yield* Effect.fromResult(ensToken(reader, loaded))
      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["approve"])

      return onePlan(reader, context.account, options.to === null ? "Clear token approval" : "Approve token", {
        to: token.contract,
        // The NameWrapper's `approve(address,uint256)` has ERC-721's signature.
        data: encodeFunctionData({ abi: Abis.shared.erc721, functionName: "approve", args: [to, token.tokenId] }),
        value: BigInt(0)
      }, [parts.name])
    }),
    value: () => undefined
  })
}

/** @internal */
export const setDelegate = (options: Approval.setDelegate.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Approval.setDelegate"

  return makeWrite({
    options,
    operation,
    contractKind: "resolver",
    plan: Effect.fnUntraced(function*(context) {
      const { reader, loaded, parts } = yield* loadTarget(context, options.name, operation)
      const delegate = yield* Effect.fromResult(requireAddress(options.delegate, "delegate", reader.context))

      // A Basenames or Linea name keeps its delegates on its L2, where it must be registered.
      const l2 = loaded.kind === "available"
        ? yield* Effect.flatMap(
          Effect.promise(() => import("../namespace/l2Write.ts")),
          ({ l2Target }) => l2Target(reader, parts)
        )
        : null
      if (l2 === null) yield* requireRegistered(reader, loaded)
      const delegates = yield* delegatesOf(reader, loaded)
      const target = delegates.reader
      if (delegates.resolver === null) {
        return yield* new ResolverError.ResolverError({
          reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
          ...target.context
        })
      }
      const authorization = delegates.description?.authorization
      if (authorization === "roles" || authorization === "none") {
        return yield* new ResolverError.ResolverError({
          reason: new ResolverError.ResolverProfileUnsupported({
            detail: authorization === "roles"
              ? "a PermissionedResolver grants roles, not delegates; use `Permission.setRecordAccess`"
              : "the resolver takes no writes for this name"
          }),
          ...target.context,
          contract: delegates.resolver
        })
      }

      // The resolver keeps a delegate under the account that approves it and honours only the owner's: anyone else's
      // approval would change nothing.
      const sender = l2 === null ? yield* context.sender : context.account
      if (sender !== undefined && !sameAddress(delegates.owner, sender)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.NotOwner({
            ...(delegates.owner === null ? {} : { owner: delegates.owner }),
            detail: "the resolver keeps delegates per owner and honours only the name owner's"
          }),
          ...target.context,
          account: sender,
          contract: delegates.resolver
        })
      }
      if (delegates.owner === null) {
        return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...target.context })
      }

      return onePlan(target, context.account, options.approved ? "Approve delegate" : "Revoke delegate", {
        to: delegates.resolver,
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "approve",
          args: [parts.node, delegate, options.approved]
        }),
        value: BigInt(0)
      }, [parts.name])
    }),
    value: () => undefined
  })
}
