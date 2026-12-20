import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { encodeAbiParameters, encodeFunctionData, hexToBigInt, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Wrapper from "../../Wrapper.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { loadTarget, requireHeld, requireV1 } from "../name/managerPlans.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContract } from "../rpc/readContract.ts"
import { make as makeWrite } from "../write/write.ts"
import { burnableMask, table } from "./fuses.ts"

/** @internal */
export const wrap = (options: Wrapper.wrap.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Wrapper.wrap"

  return makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    // Wrapping moves the name's registrar token or registry record, which only its holder or an operator may.
    explain: [permissionExplainer(options.name, ["transfer"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      const { state } = loaded
      const requested = options.owner === undefined
        ? undefined
        : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
      const resolver = options.resolver === undefined
        ? zeroAddress
        : yield* Effect.fromResult(requireAddress(options.resolver, "resolver", reader.context))
      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no NameWrapper")
      if (state.wrapped) {
        return yield* new NameError.NameError({ reason: new NameError.NameWrapped({}), ...reader.context })
      }
      if (parts.encodedLabel) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidName({
            input: parts.name,
            detail: "the NameWrapper stores the name's labels, so it needs the label, not its hash"
          }),
          ...reader.context
        })
      }
      if (options.fuses !== undefined && options.fuses.length > 0 && !parts.isEth2ld) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "fuses",
            input: options.fuses,
            detail: "only a .eth second-level name burns fuses while wrapping; its parent burns a subname's"
          }),
          ...reader.context
        })
      }
      // A wrapped `.eth` second-level name gets `parentCannotControl` and `isDotEth` from the NameWrapper.
      const fuses = yield* Effect.fromResult(
        burnableMask(options.fuses ?? [], table.parentCannotControl | table.isDotEth, "owner", reader.context)
      )

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["transfer"])
      // The name stays with its holder when an operator wraps it.
      const owner = requested ?? state.owner ?? sender
      if (owner === undefined || owner === null) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidAddress({ input: options.owner, detail: "pass `owner`: the name has none" }),
          ...reader.context
        })
      }

      const plan = (steps: ReadonlyArray<Plan.Step>) =>
        makePlan({
          operation,
          chainId: reader.chainId,
          account: context.account,
          steps,
          touches: { names: [parts.name], addresses: [] }
        })

      if (parts.isEth2ld) {
        // The NameWrapper wraps a registrar token sent to it with the wrapping data (`onERC721Received`), in one call
        // and without approving it first.
        return plan([{
          id: "wrap",
          description: "Wrap name",
          calls: [{
            to: contracts.baseRegistrar,
            data: encodeFunctionData({
              abi: Abis.v1.baseRegistrar,
              functionName: "safeTransferFrom",
              args: [
                state.registrant ?? owner,
                contracts.nameWrapper,
                hexToBigInt(parts.labelhash),
                encodeAbiParameters(
                  [{ type: "string" }, { type: "address" }, { type: "uint16" }, { type: "address" }],
                  [parts.label, owner, fuses, resolver]
                )
              ]
            }),
            value: BigInt(0)
          }]
        }])
      }

      // The NameWrapper takes over the registry record (`ens.setOwner`), so the record's owner approves it first. An
      // operator of that owner may wrap, but cannot approve the NameWrapper for the owner.
      const manager = state.manager ?? owner
      const approved = yield* readContract(reader, {
        address: contracts.registry,
        abi: Abis.v1.ensRegistry,
        functionName: "isApprovedForAll",
        args: [manager, contracts.nameWrapper],
        contractKind: "registry"
      })
      if (!approved && sender !== undefined && !isAddressEqual(sender, manager)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.NotApproved({
            detail:
              "the name's registry owner has not approved the NameWrapper in the registry; the owner wraps it, or "
              + "approves the NameWrapper (setApprovalForAll) first"
          }),
          ...reader.context,
          account: sender
        })
      }

      const wrapCall: Plan.Call = {
        to: contracts.nameWrapper,
        data: encodeFunctionData({
          abi: Abis.v1.nameWrapper,
          functionName: "wrap",
          args: [parts.dns, owner, resolver]
        }),
        value: BigInt(0)
      }

      return plan([
        ...(approved ? [] : [{
          id: "approve",
          description: "Approve the NameWrapper",
          calls: [{
            to: contracts.registry,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setApprovalForAll",
              args: [contracts.nameWrapper, true]
            }),
            value: BigInt(0)
          }]
        }]),
        { id: "wrap", description: "Wrap name", calls: [wrapCall] }
      ])
    }),
    value: () => undefined
  })
}
