import * as Effect from "effect/Effect"
import { type Address, isAddressEqual, maxUint64, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import type * as Wrapper from "../../Wrapper.ts"
import { nonZero, requireAddress } from "../address.ts"
import { plannedOf } from "../name/load.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"
import { requireSameOwner } from "../name/planned.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import type { Reader } from "../rpc/reader.ts"
import * as Fuses from "../wrapper/fuses.ts"
import type { PlanContext } from "../write/write.ts"
import { forkOf, forkResolver, l2Plan, l2Target, requireControl } from "./l2Write.ts"

/**
 * The `Subname.create` options an L2 subname takes, or refuses.
 *
 * @internal
 */
export interface CreateOptions {
  readonly owner?: string | undefined
  readonly resolver?: string | null | undefined
  readonly records?: Records.Changes | undefined
  readonly expiry?: bigint | undefined
  readonly fuses?: ReadonlyArray<Wrapper.Fuse> | undefined
  readonly roles?: unknown
  readonly emancipate?: boolean | undefined
  readonly upsert?: boolean | undefined
}

const unsupported = (reader: Reader, option: string, family: string) =>
  new ConfigError.ConfigError({
    reason: new ConfigError.UnsupportedOnDeployment({
      feature: `\`${option}\` on ${family} subnames`,
      detail: option === "roles" || option === "emancipate" ? "it is an ENSv2 option" : "Basenames has no NameWrapper"
    }),
    ...reader.context
  })

/**
 * Plans creating (or with `upsert`, updating) a child of a Basenames or Linea name from its parent, on the L2, or
 * `null` when the parent is in no L2 namespace. `parts` are the child's.
 *
 * **Details**
 *
 * The child gets the family's current resolver unless `resolver` names another (`"parent"`: the parent's). Records
 * go to its resolver while the signer owns the child, then the child goes to `owner`: the resolver lets only the
 * owner write. On Linea, fuses are burned in the last call, so the records are written before they apply.
 *
 * @internal
 */
export const createSubnamePlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  options: CreateOptions
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const parent = yield* Effect.fromResult(toParts(parts.name.slice(parts.name.indexOf(".") + 1), reader.context))
  const target = yield* l2Target(reader, parent)
  if (target === null) return null

  const l2 = target.reader
  const fork = yield* forkOf(target, "subnames")
  const family = target.location.id === "linea" ? "Linea Names" : "Basenames"
  if (options.roles !== undefined) return yield* unsupported(l2, "roles", family)
  if (options.emancipate !== undefined) return yield* unsupported(l2, "emancipate", family)
  if (fork.nameWrapper === undefined && options.fuses !== undefined) return yield* unsupported(l2, "fuses", family)
  if (fork.nameWrapper === undefined && options.expiry !== undefined) return yield* unsupported(l2, "expiry", family)
  if (fork.nameWrapper !== undefined && parts.encodedLabel) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidName({
        input: parts.name,
        detail: "the NameWrapper creates a subname from its label, which an encoded `[hash]` label hides"
      }),
      ...l2.context
    })
  }
  if (options.resolver === null && options.records !== undefined) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({ argument: "records", detail: "records need a resolver" }),
      ...l2.context
    })
  }

  const fuses = yield* Effect.fromResult(Fuses.encode(options.fuses ?? []))
  const owner = options.owner === undefined ? undefined : yield* Effect.fromResult(
    requireAddress(options.owner, "owner", l2.context)
  )
  const records = options.records === undefined
    ? []
    : yield* recordCalls(parts, options.records, { keying: "node" }, l2.context)

  const { readL2State } = yield* Effect.promise(() => import("./l2State.ts"))
  const { child, planned } = yield* Effect.all({
    child: readL2State(l2, target.location, parts),
    planned: plannedOf(l2, parts)
  }, { concurrency: "unbounded" })
  const exists = child.owner !== null
  if (!exists && nonZero(planned.owner) !== null) {
    return yield* new NameError.NameError({
      reason: new NameError.NameNotAvailable({ detail: "an earlier write of the same send creates it" }),
      ...l2.context
    })
  }
  if (exists && owner === undefined) yield* requireSameOwner(l2, parts.name, planned)
  if (exists && options.upsert !== true) {
    return yield* new NameError.NameError({
      reason: new NameError.NameNotAvailable({ detail: "the subname exists; pass `upsert: true` to update it" }),
      ...l2.context
    })
  }

  const signer = context.account
  if (signer !== undefined) {
    // An existing child is rewritten, which a burned `cannotCreateSubdomain` allows; its own PCC does not.
    const parentFuses = yield* requireControl(
      l2,
      fork,
      parent,
      signer,
      exists ? undefined : "cannotCreateSubdomain"
    )
    if (exists && Fuses.has(child.fuses, "parentCannotControl")) {
      return yield* new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.FuseBurned({ detail: `${parts.name} burned \`parentCannotControl\`` }),
        ...l2.context,
        account: signer
      })
    }
    // The NameWrapper burns parent-controlled fuses only under a parent that cannot be unwrapped.
    if ((fuses & ~0xffff) !== 0 && !Fuses.has(parentFuses, "cannotUnwrap")) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidFuses({
          input: options.fuses,
          detail: `${parent.name} must burn \`cannotUnwrap\` before its subnames take parent-controlled fuses`
        }),
        ...l2.context
      })
    }
  }

  const finalOwner: Address | undefined = owner ?? (exists ? child.owner ?? undefined : signer)
  if (finalOwner === undefined) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({ argument: "owner", detail: "pass `owner`, or prepare for an account" }),
      ...l2.context
    })
  }

  let resolver: Address
  if (options.resolver === "parent") {
    if (target.state.resolver === null) {
      return yield* new ResolverError.ResolverError({
        reason: new ResolverError.ResolverNotFound({ ensName: parent.name }),
        ...l2.context
      })
    }
    resolver = yield* forkResolver(target, fork, target.state.resolver)
  } else {
    // An upsert keeps the child's resolver unless told otherwise.
    resolver = yield* forkResolver(
      target,
      fork,
      options.resolver === undefined ? exists && child.resolver !== null ? child.resolver : "default" : options.resolver
    )
  }

  const node = { parentNode: parent.node, label: parts.label, labelhash: parts.labelhash }
  const ttl = child.ttl ?? BigInt(0)
  const record = (recordOwner: Address, burned: number): Plan.Call =>
    fork.nameWrapper === undefined
      ? V1Calls.registrySetSubnodeRecord(fork.registry, node, { owner: recordOwner, resolver, ttl })
      : V1Calls.wrapperSetSubnodeRecord(fork.nameWrapper, node, {
        owner: recordOwner,
        resolver,
        ttl,
        fuses: burned,
        // The NameWrapper caps the expiry at the parent's.
        expiry: options.expiry ?? maxUint64
      })
  // A resolver lets only the child's owner write, so records for another owner go in while the signer owns it.
  const handover = records.length > 0 && (signer === undefined || !isAddressEqual(finalOwner, signer))
  if (handover && signer === undefined) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "records",
        detail: "records for another owner are written by the signer first; prepare for an account"
      }),
      ...l2.context
    })
  }

  const recordsCall = records.length === 0 ? [] : [resolverCall(resolver, records)]
  const calls = handover && signer !== undefined
    ? [record(signer, 0), ...recordsCall, record(finalOwner, fuses)]
    : [record(finalOwner, fuses), ...recordsCall]

  return l2Plan(target, context, parts, [{
    id: "subname",
    description: exists ? "Update subname" : "Create subname",
    calls
  }])
})

/**
 * The `Subname.update` changes an L2 subname takes.
 *
 * @internal
 */
export interface UpdateChanges {
  readonly owner?: Address | undefined
  /** The zero address removes the resolver. */
  readonly resolver?: Address | undefined
  readonly expiry?: bigint | undefined
}

// The fuses that guard each of the holder's own changes on a Linea name.
const holderFuses = { resolver: "cannotSetResolver", owner: "cannotTransfer" } as const

/**
 * Plans changing a Basenames or Linea subname's owner, resolver or expiry on its L2, or `null` when it is in no L2
 * namespace. `parts` are the child's, `parent` its parent's.
 *
 * **Details**
 *
 * The child's holder changes it first: `setResolver`, `extendExpiry` with `canExtendExpiry`, and the owner last. Else
 * its parent rewrites it with `setSubnodeRecord`, unless a Linea child burned `parentCannotControl`; the parent
 * always extends its expiry. A Basenames subname has no expiry.
 *
 * @internal
 */
export const updateSubnamePlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  parent: Parts,
  options: {
    readonly owner?: string | undefined
    readonly resolver?: string | null | undefined
    readonly expiry?: bigint | undefined
  }
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const target = yield* l2Target(reader, parts)
  if (target === null) return null

  const l2 = target.reader
  const fork = yield* forkOf(target, "subnames")
  const { state } = target
  const wrapped = fork.nameWrapper !== undefined
  if (!wrapped && options.expiry !== undefined) return yield* unsupported(l2, "expiry", "Basenames")
  if (options.expiry !== undefined && state.expiry !== null && options.expiry < state.expiry) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidExpiry({
        detail: `the subname expires at ${state.expiry}, and an expiry is never reduced`
      }),
      ...l2.context
    })
  }

  const changes: UpdateChanges = {
    owner: options.owner === undefined
      ? undefined
      : yield* Effect.fromResult(requireAddress(options.owner, "owner", l2.context)),
    resolver: options.resolver === undefined ? undefined : yield* forkResolver(target, fork, options.resolver),
    expiry: options.expiry
  }
  const holder = state.owner
  const child = { parentNode: parent.node, label: parts.label, labelhash: parts.labelhash }
  const signer = context.account

  // The holder's route, when the signer controls the child and no fuse guards a change.
  const asHolder = signer === undefined
    ? undefined
    : yield* Effect.option(requireControl(l2, fork, parts, signer))
  const holderBlocked = asHolder === undefined || asHolder._tag === "None"
    ? true
    : (changes.resolver !== undefined && Fuses.has(asHolder.value, holderFuses.resolver))
      || (changes.owner !== undefined && Fuses.has(asHolder.value, holderFuses.owner))
      || (changes.expiry !== undefined && !Fuses.has(asHolder.value, "canExtendExpiry"))
  if (signer === undefined || !holderBlocked) {
    return l2Plan(target, context, parts, [{
      id: "update",
      description: "Update subname",
      calls: [
        ...(changes.resolver === undefined ? [] : [V1Calls.setResolver(fork.to, parts.node, changes.resolver)]),
        ...(changes.expiry === undefined || fork.nameWrapper === undefined
          ? []
          : [V1Calls.extendExpiry(fork.nameWrapper, child, changes.expiry)]),
        // The owner changes last: it gives up the signer's authority.
        ...(changes.owner === undefined
          ? []
          : [
            fork.nameWrapper === undefined || holder === null
              ? V1Calls.setOwner(fork.registry, parts.node, changes.owner)
              : V1Calls.safeTransferFrom(fork.nameWrapper, holder, changes.owner, parts.node)
          ])
      ]
    }])
  }

  // The parent's route.
  yield* requireControl(l2, fork, parent, signer)
  const rewrites = changes.owner !== undefined || changes.resolver !== undefined
  if (fork.nameWrapper !== undefined && rewrites && Fuses.has(state.fuses, "parentCannotControl")) {
    return yield* new AuthorizationError.AuthorizationError({
      reason: new AuthorizationError.FuseBurned({ detail: `${parts.name} burned \`parentCannotControl\`` }),
      ...l2.context,
      account: signer
    })
  }
  if (fork.nameWrapper !== undefined && rewrites && parts.encodedLabel) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidName({
        input: parts.name,
        detail: "the NameWrapper rewrites a subname from its label, which an encoded `[hash]` label hides"
      }),
      ...l2.context
    })
  }

  if (changes.owner === undefined && rewrites) {
    yield* requireSameOwner(l2, parts.name, yield* plannedOf(l2, parts))
  }
  const owner = changes.owner ?? holder ?? signer
  const resolver = changes.resolver ?? state.resolver ?? zeroAddress
  const ttl = state.ttl ?? BigInt(0)
  const call = fork.nameWrapper === undefined
    ? V1Calls.registrySetSubnodeRecord(fork.registry, child, { owner, resolver, ttl })
    : !rewrites && changes.expiry !== undefined
    ? V1Calls.extendExpiry(fork.nameWrapper, child, changes.expiry)
    : V1Calls.wrapperSetSubnodeRecord(fork.nameWrapper, child, {
      owner,
      resolver,
      ttl,
      fuses: 0,
      expiry: changes.expiry ?? state.expiry ?? BigInt(0)
    })

  return l2Plan(target, context, parts, [{ id: "update", description: "Update subname", calls: [call] }])
})

/**
 * Plans removing a Basenames or Linea subname on its L2, or `null` when it is in no L2 namespace: its parent clears
 * the record with `setSubnodeRecord`, else its holder with `setRecord`. A Linea child that burned
 * `parentCannotControl` is removed only by its holder, and only while no fuse guards its record.
 *
 * @internal
 */
export const removeSubnamePlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  parent: Parts
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const target = yield* l2Target(reader, parts)
  if (target === null) return null

  const l2 = target.reader
  const fork = yield* forkOf(target, "subnames")
  const child = { parentNode: parent.node, label: parts.label, labelhash: parts.labelhash }
  const zero = { owner: zeroAddress, resolver: zeroAddress, ttl: BigInt(0) }
  const byParent = fork.nameWrapper === undefined
    ? V1Calls.registrySetSubnodeRecord(fork.registry, child, zero)
    : V1Calls.wrapperSetSubnodeRecord(fork.nameWrapper, child, { ...zero, fuses: 0, expiry: BigInt(0) })
  const plan = (call: Plan.Call) =>
    l2Plan(target, context, parts, [{ id: "remove", description: "Remove subname", calls: [call] }])

  const signer = context.account
  if (signer === undefined) return plan(byParent)

  const parentReaches = !Fuses.has(target.state.fuses, "parentCannotControl")
    && (fork.nameWrapper === undefined || !parts.encodedLabel)
  const asParent = parentReaches ? yield* Effect.option(requireControl(l2, fork, parent, signer)) : undefined
  if (asParent !== undefined && asParent._tag === "Some") return plan(byParent)

  // `setRecord` to the zero address unwraps a wrapped child, so every fuse guarding its fields must be unburned.
  const fuses = yield* requireControl(l2, fork, parts, signer)
  const burned = (["cannotUnwrap", "cannotTransfer", "cannotSetResolver", "cannotSetTtl"] as const).find((fuse) =>
    Fuses.has(fuses, fuse)
  )
  if (burned !== undefined) {
    return yield* new AuthorizationError.AuthorizationError({
      reason: new AuthorizationError.FuseBurned({ detail: `${parts.name} burned \`${burned}\`` }),
      ...l2.context,
      account: signer
    })
  }

  return plan(V1Calls.clearRecord(fork.to, parts.node))
})
