import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual, maxUint64, namehash, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Wrapper from "../../Wrapper.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { loadTarget, requireHeld, requireV1, type Target } from "../name/managerPlans.ts"
import { setChildFuses as setChildFusesCall } from "../name/v1Calls.ts"
import { authorize } from "../permission/check.ts"
import { wrapperHolds } from "../permission/evaluate.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { burnableMask, requireLockedParent, table } from "./fuses.ts"

const nameError = ({ reader }: Target, reason: NameError.Reason) =>
  new NameError.NameError({ reason, ...reader.context })

// The NameWrapper must hold the name: its registry owner is the NameWrapper and the token has a holder.
const requireWrapped = (target: Target, nameWrapper: Address, detail?: string) => {
  const v1 = target.loaded.data.v1

  return v1 !== undefined && wrapperHolds(v1, nameWrapper)
    ? Effect.succeed(v1.wrapper)
    : Effect.fail(nameError(target, new NameError.NameNotWrapped(detail === undefined ? {} : { detail })))
}

const onePlan = (
  context: PlanContext,
  target: Target,
  operation: string,
  description: string,
  call: Plan.Call
): Plan.Plan =>
  makePlan({
    operation,
    chainId: target.reader.chainId,
    account: context.account,
    steps: [{ id: "write", description, calls: [call] }],
    touches: { names: [target.parts.name], addresses: [] }
  })

/** @internal */
export const unwrap = (options: Wrapper.unwrap.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Wrapper.unwrap"

  return makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    explain: [permissionExplainer(options.name, ["unwrap"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      const requested = options.owner === undefined
        ? undefined
        : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no NameWrapper")
      const wrapper = yield* requireWrapped(target, contracts.nameWrapper)

      // The holder keeps the name when an operator unwraps it (L21).
      const owner = requested ?? wrapper.owner
      if (isAddressEqual(owner, zeroAddress) || isAddressEqual(owner, contracts.nameWrapper)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidAddress({
            input: owner,
            detail: "an unwrapped name's owner is neither the zero address nor the NameWrapper"
          }),
          ...reader.context
        })
      }

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["unwrap"])

      const parentNode = namehash(parts.name.slice(parts.label.length + 1))

      return onePlan(context, target, operation, "Unwrap name", {
        to: contracts.nameWrapper,
        data: parts.isEth2ld
          ? encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "unwrapETH2LD",
            args: [parts.labelhash, owner, owner]
          })
          : encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "unwrap",
            args: [parentNode, parts.labelhash, owner]
          }),
        value: BigInt(0)
      })
    }),
    value: () => undefined
  })
}

/** @internal */
export const setFuses = (options: Wrapper.setFuses.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Wrapper.setFuses"

  return makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    explain: [permissionExplainer(options.name, ["burnFuses"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no NameWrapper")
      const wrapper = yield* requireWrapped(target, contracts.nameWrapper)
      const mask = yield* Effect.fromResult(burnableMask(options.fuses, wrapper.fuses, "owner", reader.context))

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["burnFuses"])

      return onePlan(context, target, operation, "Burn fuses", {
        to: contracts.nameWrapper,
        data: encodeFunctionData({ abi: Abis.v1.nameWrapper, functionName: "setFuses", args: [parts.node, mask] }),
        value: BigInt(0)
      })
    }),
    value: () => undefined
  })
}

/** @internal */
export const setChildFuses = (
  options: Wrapper.setChildFuses.Options
): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Wrapper.setChildFuses"
  const names = options.fuses ?? []

  return makeWrite({
    options,
    operation,
    contractKind: "wrapper",
    // The parent's holder or an operator burns a child's fuses.
    explain: [permissionExplainer(options.name.slice(options.name.indexOf(".") + 1), ["manageSubnames"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      if (names.length === 0 && options.expiry === undefined) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({ argument: "fuses", detail: "pass `fuses`, `expiry` or both" }),
          ...reader.context
        })
      }
      if (options.expiry !== undefined && (options.expiry < BigInt(0) || options.expiry > maxUint64)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidExpiry({ detail: "an expiry is a number of seconds from 0 to 2^64 - 1" }),
          ...reader.context
        })
      }
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no NameWrapper")
      if (parts.isEth2ld) {
        return yield* nameError(
          target,
          new NameError.UnsupportedProtocol({
            operation,
            detail: "a .eth second-level name has no parent that burns its fuses; its owner burns them with "
              + "Wrapper.setFuses"
          })
        )
      }
      const child = yield* requireWrapped(target, contracts.nameWrapper)

      const parent = yield* loadTarget(context, parts.name.slice(parts.label.length + 1), operation)
      yield* requireHeld(parent.reader, parent.loaded)
      const parentData = yield* requireWrapped(parent, contracts.nameWrapper, "the parent is not wrapped")

      const mask = yield* Effect.fromResult(burnableMask(names, child.fuses, "parent", reader.context))
      yield* Effect.fromResult(requireLockedParent(names, mask, parentData.fuses, reader.context))
      // `>>> 0` keeps the union unsigned, as `getData` reads it, when the child burned bit 31 (an unnamed parent fuse).
      if ((child.fuses & table.parentCannotControl) !== 0 && ((child.fuses | mask) >>> 0) !== child.fuses) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.FuseBurned({
            detail: `${parts.name} burned parentCannotControl, so its parent burns no more fuses; its owner burns `
              + "owner-controlled ones with Wrapper.setFuses"
          }),
          ...reader.context
        })
      }

      // Emancipating with the child's current expiry would leave it as short as it is; the parent's is the longest
      // the NameWrapper allows. It never shortens an expiry, and caps it at the parent's.
      const requested = options.expiry
        ?? ((mask & table.parentCannotControl) !== 0 ? parentData.expiry : BigInt(0))
      const expiry = requested > parentData.expiry ? parentData.expiry : requested
      const effective = expiry > child.expiry ? expiry : child.expiry
      if (mask !== 0 && effective <= loaded.data.now) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidExpiry({
            detail: `${parts.name} has expired, and the NameWrapper clears an expired name's fuses: pass a later expiry`
          }),
          ...reader.context
        })
      }

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(parent.reader, parent.loaded, sender, ["manageSubnames"])

      return onePlan(
        context,
        target,
        operation,
        "Set child fuses",
        setChildFusesCall(
          contracts.nameWrapper,
          { parentNode: parent.parts.node, label: parts.label, labelhash: parts.labelhash },
          mask,
          expiry
        )
      )
    }),
    value: () => undefined
  })
}

/** @internal */
export const sync = (options: Wrapper.sync.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Wrapper.sync"

  return makeWrite({
    options,
    operation,
    contractKind: "registrar",
    plan: Effect.fnUntraced(function*(context) {
      const reader = { ...context.reader, context: { ...context.reader.context, operation } }
      const renewer = context.ens.deployment.v2?.migration.ethRenewerV1
      if (options.names.length === 0) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({ argument: "names", detail: "pass at least one name" }),
          ...reader.context
        })
      }
      if (renewer === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({
            feature: "Syncing NameWrapper expiries (ENSv2's renewer)"
          }),
          ...reader.context
        })
      }

      const targets = yield* Effect.forEach(
        Arr.dedupe(options.names),
        Effect.fnUntraced(function*(name) {
          const target = yield* loadTarget(context, name, operation)
          const { parts, loaded } = target
          if (!parts.isEth2ld || parts.encodedLabel) {
            return yield* new InputError.InputError({
              reason: new InputError.InvalidName({
                input: name,
                detail: "only a .eth second-level name with a known label has a registrar expiry to sync"
              }),
              ...target.reader.context
            })
          }
          yield* requireV1(target, operation, "ENSv2 names have no NameWrapper")
          if (!loaded.state.wrapped) return yield* nameError(target, new NameError.NameNotWrapped({}))
          // The registrar renews (here by 0 seconds) only until the grace period ends.
          if (loaded.state.status === "expired") {
            return yield* nameError(
              target,
              new NameError.NameExpired(loaded.state.expiry === null ? {} : { expiry: loaded.state.expiry })
            )
          }

          return target
        }),
        { concurrency: "unbounded" }
      )
      const labels = Arr.map(targets, (target) => target.parts.label)

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "write",
          description: "Sync NameWrapper expiries",
          calls: [{
            to: renewer,
            data: encodeFunctionData({ abi: Abis.v2.ethRenewerV1, functionName: "syncWrapper", args: [labels] }),
            value: BigInt(0)
          }]
        }],
        touches: { names: Arr.map(targets, (target) => target.parts.name), addresses: [] }
      })
    }),
    value: () => undefined
  })
}
