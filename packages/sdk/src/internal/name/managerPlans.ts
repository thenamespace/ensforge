import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { isAddressEqual, maxUint64, zeroAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Name from "../../Name.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { authorize, checkLoaded, explainDenied, managerCheck } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { load, type Loaded } from "./load.ts"
import { type Parts, parts as toParts } from "./parts.ts"
import { registrarReclaim, setOwner, setTtl as setTtlCall } from "./v1Calls.ts"
import { requireRegistered } from "./write.ts"

/**
 * A name a write changes: its parts, a reader whose context names the write and the name, and its loaded state.
 *
 * @internal
 */
export interface Target {
  readonly parts: Parts
  readonly reader: Reader
  readonly loaded: Loaded
}

/**
 * Parses and loads the name a write changes.
 *
 * @internal
 */
export const loadTarget = Effect.fnUntraced(function*(
  context: PlanContext,
  name: string,
  operation: string
): Effect.fn.Return<Target, EnsforgeError.EnsforgeError> {
  const parts = yield* Effect.fromResult(toParts(name, { ...context.reader.context, operation }))
  const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

  return { parts, reader, loaded: yield* load(reader, parts) }
})

/**
 * The deployment's ENSv1 contracts for a write that exists only on ENSv1: an ENSv2 name fails with `NameError`
 * (`UnsupportedProtocol`) saying why.
 *
 * @internal
 */
export const requireV1 = (
  { reader, loaded }: Target,
  operation: string,
  detail: string
): Effect.Effect<Deployments.V1Contracts, EnsforgeError.EnsforgeError> => {
  const contracts = reader.ens.deployment.v1?.contracts
  if (loaded.state.protocol === "v2") {
    return Effect.fail(
      new NameError.NameError({ reason: new NameError.UnsupportedProtocol({ operation, detail }), ...reader.context })
    )
  }
  if (contracts === undefined) {
    return Effect.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({ feature: operation }),
        ...reader.context
      })
    )
  }

  return Effect.succeed(contracts)
}

/**
 * Fails unless ENS's registries hold the name, registered. Unlike record writes, ownership writes take a name ENSv2
 * resolution no longer reaches: its ENSv1 owner still holds it, and can still move or migrate it.
 *
 * @internal
 */
export const requireHeld = (reader: Reader, loaded: Loaded): Effect.Effect<void, EnsforgeError.EnsforgeError> =>
  requireRegistered(reader, loaded).pipe(
    Effect.catchIf((error) => error._tag === "NameError" && error.reason._tag === "NameUnreachable", () => Effect.void)
  )

const unsupported = ({ reader }: Target, operation: string, detail: string) =>
  new NameError.NameError({ reason: new NameError.UnsupportedProtocol({ operation, detail }), ...reader.context })

const onePlan = (
  context: PlanContext,
  { reader, parts }: Target,
  operation: string,
  description: string,
  call: Plan.Call
): Plan.Plan =>
  makePlan({
    operation,
    chainId: reader.chainId,
    account: context.account,
    steps: [{ id: "write", description, calls: [call] }],
    touches: { names: [parts.name], addresses: [] }
  })

/** @internal */
export const setManager = (options: Name.setManager.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Name.setManager"

  return makeWrite({
    options,
    operation,
    contractKind: "registry",
    explain: [permissionExplainer(options.name, ["setManager"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      const manager = yield* Effect.fromResult(requireAddress(options.manager, "manager", reader.context))
      // The registry record is all there is of a subname: without its owner, only the parent could bring it back.
      if (!parts.isEth2ld && isAddressEqual(manager, zeroAddress)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidAddress({ input: manager, detail: "a subname's manager is its owner" }),
          ...reader.context,
          ensName: parts.name
        })
      }

      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no manager")
      if (loaded.state.wrapped) {
        return yield* unsupported(target, operation, "the NameWrapper manages a wrapped name; unwrap it first")
      }

      // A `.eth` second-level name's registrant reclaims it for the new manager; a manager who is not its registrant
      // hands the registry record on directly.
      const sender = yield* context.sender
      const checks = sender === undefined ? undefined : yield* checkLoaded(reader, loaded, sender, [
        "reclaim",
        "setManager"
      ])
      const { byRegistrant, check } = managerCheck(loaded.state.registrant, checks?.[0], checks?.[1])
      if (check !== undefined) {
        const denied = explainDenied([check], { ...reader.context, account: sender })
        if (Option.isSome(denied)) return yield* denied.value
      }

      return onePlan(
        context,
        target,
        operation,
        "Set manager",
        byRegistrant
          ? registrarReclaim(contracts.baseRegistrar, parts.labelhash, manager)
          : setOwner(contracts.registry, parts.node, manager)
      )
    }),
    value: () => undefined
  })
}

/** @internal */
export const reclaim = (options: Name.reclaim.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Name.reclaim"

  return makeWrite({
    options,
    operation,
    contractKind: "registrar",
    explain: [permissionExplainer(options.name, ["reclaim"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      const requested = options.owner === undefined
        ? undefined
        : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no registrant to reclaim them")
      const { registrant } = loaded.state
      if (loaded.state.wrapped || registrant === null) {
        return yield* unsupported(target, operation, "only an unwrapped .eth second-level name has a registrant")
      }

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["reclaim"])

      return onePlan(
        context,
        target,
        operation,
        "Reclaim name",
        registrarReclaim(contracts.baseRegistrar, parts.labelhash, requested ?? sender ?? registrant)
      )
    }),
    value: () => undefined
  })
}

/** @internal */
export const setTtl = (options: Name.setTtl.Options): Write.Write<void, EnsforgeError.EnsforgeError> => {
  const operation = "Name.setTtl"

  return makeWrite({
    options,
    operation,
    contractKind: "registry",
    explain: [permissionExplainer(options.name, ["setTtl"])],
    plan: Effect.fnUntraced(function*(context) {
      const target = yield* loadTarget(context, options.name, operation)
      const { reader, loaded, parts } = target
      if (options.ttl < BigInt(0) || options.ttl > maxUint64) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "ttl",
            input: options.ttl,
            detail: "a TTL is a number of seconds from 0 to 2^64 - 1"
          }),
          ...reader.context
        })
      }

      // Basenames and Linea names keep their TTL in their L2's registry.
      if (loaded.kind === "available") {
        const { setTtlPlan } = yield* Effect.promise(() => import("../namespace/l2Write.ts"))
        const l2 = yield* setTtlPlan(context, reader, parts, options.ttl)
        if (l2 !== null) return l2
      }
      yield* requireHeld(reader, loaded)
      const contracts = yield* requireV1(target, operation, "ENSv2 names have no TTL")

      const sender = yield* context.sender
      if (sender !== undefined) yield* authorize(reader, loaded, sender, ["setTtl"])

      return onePlan(
        context,
        target,
        operation,
        "Set TTL",
        setTtlCall(loaded.state.wrapped ? contracts.nameWrapper : contracts.registry, parts.node, options.ttl)
      )
    }),
    value: () => undefined
  })
}
