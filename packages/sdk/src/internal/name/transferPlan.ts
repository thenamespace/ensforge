import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"
import { type Address, encodeFunctionData, getAddress, isAddress, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Name from "../../Name.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"
import { sameAddress } from "../address.ts"
import { authorize } from "../permission/check.ts"
import type { NameOperation } from "../permission/evaluate.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { staleBy } from "../plan/earlier.ts"
import { make as makePlan } from "../plan/plan.ts"
import { delegatesOf, regeneratedTokenId } from "../registry/delegates.ts"
import { changesRoles } from "../registry/planned.ts"
import { namesOf } from "../role/table.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { ethAddressCall } from "./ethAddress.ts"
import { loadTarget, requireHeld, requireV1, type Target } from "./managerPlans.ts"
import { recordControl } from "./transferRecords.ts"
import { registrarReclaim, registrarTransfer, safeTransferFrom, setOwner } from "./v1Calls.ts"

const operation = "Name.transfer"

const invalidRecipient = (reader: Reader, input: string, detail: string) =>
  new InputError.InputError({ reason: new InputError.InvalidAddress({ input, detail }), ...reader.context })

// `to` as an address: an address as given, or the ETH address of a name, trimmed of the whitespace a paste brings.
const recipientOf = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  to: string
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const input = Str.trim(to)
  const address = isAddress(input)
    ? getAddress(input)
    : Str.includes(".")(input)
    ? yield* Effect.flatMap(
      Effect.promise(() => import("../records/get.ts")),
      ({ getAddress: getEthAddress }) => getEthAddress(context.ens, { name: input })
    ).pipe(Effect.flatMap((resolved) =>
      resolved !== null && isAddress(resolved)
        ? Effect.succeed(getAddress(resolved))
        : Effect.fail(invalidRecipient(reader, to, `\`to\` names ${input}, which has no ETH address`))
    ))
    : yield* invalidRecipient(reader, to, "`to` is neither an address nor a name")
  if (isAddressEqual(address, zeroAddress)) {
    return yield* invalidRecipient(reader, to, "a transfer to the zero address would burn the name")
  }

  return address
})

interface Move {
  readonly calls: ReadonlyArray<Plan.Call>
  readonly operations: ReadonlyArray<NameOperation>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

const alreadyHeld = (reader: Reader, to: Address) =>
  new InputError.InputError({
    reason: new InputError.InvalidArgument({ argument: "to", input: to, detail: "the name already belongs to it" }),
    ...reader.context
  })

const refuseRole = (reader: Reader, detail: string) =>
  new NameError.NameError({
    reason: new NameError.UnsupportedProtocol({ operation: "Name.transfer with `role: \"registrant\"`", detail }),
    ...reader.context
  })

// ENSv1: the NameWrapper token, the `.eth` registrar token (and with `owner`, the registry record after a reclaim),
// or the registry record of a subname.
const v1Move = Effect.fnUntraced(function*(
  target: Target,
  to: Address,
  role: "owner" | "registrant"
): Effect.fn.Return<Move, EnsforgeError.EnsforgeError> {
  const { reader, loaded: { planned, state }, parts } = target
  const contracts = yield* requireV1(target, operation, "the name is on ENSv2")

  const owner = state.owner
  if (state.wrapped && owner !== null) {
    if (role === "registrant") return yield* refuseRole(reader, "a wrapped name has no registrant apart from its owner")
    if (sameAddress(owner, to)) return yield* alreadyHeld(reader, to)

    return {
      calls: [safeTransferFrom(contracts.nameWrapper, owner, to, parts.node)],
      operations: ["transfer"],
      warnings: []
    }
  }

  const { registrant } = state
  if (registrant === null) {
    if (role === "registrant") return yield* refuseRole(reader, "only a .eth second-level name has a registrant")
    if (sameAddress(state.manager, to)) return yield* alreadyHeld(reader, to)

    return { calls: [setOwner(contracts.registry, parts.node, to)], operations: ["transfer"], warnings: [] }
  }

  // Only the registrant may point the registry owner (manager) at `to`, so the reclaim goes before the token moves. An
  // earlier write of the same send may move the manager away from `to`.
  const reclaim = role === "owner" && !sameAddress(planned.owner ?? state.manager, to)
    ? [registrarReclaim(contracts.baseRegistrar, parts.labelhash, to)]
    : []
  const move = sameAddress(registrant, to)
    ? []
    : [registrarTransfer(contracts.baseRegistrar, registrant, to, parts.labelhash)]
  if (reclaim.length + move.length === 0) return yield* alreadyHeld(reader, to)

  return { calls: [...reclaim, ...move], operations: ["transfer"], warnings: [] }
})

// ENSv2: revocations of others' roles (`delegates: "revoke"`), then the move of the token ID they leave. A safe
// transfer needs an emancipated registry and the holder as the only assignee of its unemancipated roles; the registry
// checks that against the token ID as a resource, which a regenerated token never is (D9.4), so a regeneration in the
// plan forces an unsafe one. `unsafeTransfer` still checks the receiver.
const v2Move = Effect.fnUntraced(function*(
  { reader, loaded: { state }, parts }: Target,
  options: {
    readonly to: Address
    readonly sender: Address | undefined
    readonly unsafe: boolean | "auto"
    readonly delegates: "keep" | "revoke"
  }
): Effect.fn.Return<Move, EnsforgeError.EnsforgeError> {
  const { registry, tokenId, owner, resource } = state
  if (registry === null || tokenId === null || owner === null || resource === null) {
    return yield* new NameError.NameError({ reason: new NameError.NameNotRegistered({}), ...reader.context })
  }
  if (isAddressEqual(owner, options.to)) return yield* alreadyHeld(reader, options.to)

  // The reads below show neither the new token id an earlier role change gives the name, nor its new delegate.
  if (
    Arr.some(reader.earlier, (plan) =>
      Arr.some(plan.calls, (call) => changesRoles(call, registry, tokenId))
      && (options.delegates === "revoke"
        || Arr.some(plan.warnings, ({ code }) => code === "TOKEN_ID_REGENERATED")))
  ) {
    return yield* staleBy(
      reader,
      `an earlier write of the same send grants or revokes roles on ${parts.name}; send that one first and transfer the name after `
        + "it lands",
      registry
    )
  }

  const contract = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const { delegates, emancipated, onlyAssignee } = yield* Effect.all({
    delegates: delegatesOf(reader, {
      name: parts.name,
      registry,
      resource,
      tokenId,
      owner,
      sender: options.sender ?? owner,
      revoke: options.delegates === "revoke"
    }),
    emancipated: readContract(reader, { ...contract, functionName: "isEmancipated" }),
    onlyAssignee: readContract(reader, {
      ...contract,
      functionName: "isOnlyAssignee",
      args: [tokenId, Roles.registryBitmaps.unemancipated, owner]
    })
  }, { concurrency: "unbounded" })

  const warnings: Array<Plan.Warning> = []
  if (delegates.retained !== BigInt(0)) {
    warnings.push({
      code: "ROLES_RETAINED",
      message: `Other accounts keep ${
        Arr.join(namesOf(delegates.retained, "registry"), ", ")
      } on ${parts.name} after the transfer.`
    })
  }

  const safe = emancipated && onlyAssignee && delegates.regenerations === 0
  const reason = !emancipated
    ? "the registry is not emancipated: its root role holders keep control of its names"
    : "other accounts hold roles on the name, or its token was regenerated since it was minted"
  if (options.unsafe === false && !safe) {
    return yield* !emancipated
      ? new NameError.NameError({ reason: new NameError.RegistryNotEmancipated({ detail: reason }), ...reader.context })
      : new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.TransferDisallowed({
          detail: `${reason}; revoke them with \`delegates: "revoke"\`, or transfer with \`unsafe: "auto"\``
        }),
        ...reader.context,
        contract: registry
      })
  }

  const unsafe = options.unsafe === true || !safe
  if (unsafe && options.unsafe === "auto") {
    warnings.push({ code: "TRANSFER_UNSAFE", message: `Sent with unsafeTransfer: ${reason}.` })
  }

  const moved = regeneratedTokenId(tokenId, delegates.regenerations)
  const transfer: Plan.Call = {
    to: registry,
    data: unsafe
      ? encodeFunctionData({ abi: contract.abi, functionName: "unsafeTransfer", args: [options.to, moved, "0x"] })
      : encodeFunctionData({
        abi: contract.abi,
        functionName: "safeTransferFrom",
        args: [owner, options.to, moved, BigInt(1), "0x"]
      }),
    value: BigInt(0)
  }

  return { calls: [...delegates.revokes, transfer], operations: ["transfer"], warnings }
})

/** @internal */
export const transfer = (options: Name.transfer.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    explain: [permissionExplainer(options.name, ["transfer"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      const to = yield* recipientOf(context, reader, options.to)
      // Basenames and Linea names move on their L2.
      if (loaded.kind === "available") {
        const { transferPlan } = yield* Effect.promise(() => import("../namespace/l2Transfer.ts"))
        const l2 = yield* transferPlan(context, reader, parts, to, options)
        if (l2 !== null) return l2
      }
      yield* requireHeld(reader, loaded)

      const sender = yield* context.sender
      if (loaded.state.protocol === "v2" && options.role === "registrant") {
        return yield* refuseRole(reader, "an ENSv2 name has no registrant apart from its owner")
      }
      const move = loaded.state.protocol === "v2"
        ? yield* v2Move(target, {
          to,
          sender,
          unsafe: options.unsafe ?? "auto",
          delegates: options.delegates ?? "keep"
        })
        : yield* v1Move(target, to, options.role ?? "owner")
      if (sender !== undefined) yield* authorize(reader, loaded, sender, move.operations)

      // The recipient's address is written first, while the sender still controls the records.
      const ethAddress = options.setEthAddress === true
        ? yield* ethAddressCall(reader, loaded, sender, to)
        : { calls: [], warnings: [] }
      const control = yield* recordControl(reader, loaded, { sender, to, records: options.records ?? "keep" })

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "transfer",
          description: "Transfer name",
          calls: [...ethAddress.calls, ...control.before, ...move.calls, ...control.after]
        }],
        warnings: [...move.warnings, ...ethAddress.warnings, ...control.warnings],
        touches: { names: [parts.name], addresses: [] }
      })
    }),
    value: () => undefined
  })
