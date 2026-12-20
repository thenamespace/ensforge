import * as Effect from "effect/Effect"
import { type Address, isAddressEqual, maxUint64 } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as Wrapper from "../../Wrapper.ts"
import { requireAddress } from "../address.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import type { Reader } from "../rpc/reader.ts"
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

  const fuses = yield* Effect.fromResult(Wrapper.encodeFuses(options.fuses ?? []))
  const owner = options.owner === undefined ? undefined : yield* Effect.fromResult(
    requireAddress(options.owner, "owner", l2.context)
  )
  const records = options.records === undefined
    ? []
    : yield* recordCalls(parts, options.records, { keying: "node" }, l2.context)

  const { readL2State } = yield* Effect.promise(() => import("./l2State.ts"))
  const child = yield* readL2State(l2, target.location, parts)
  const exists = child.owner !== null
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
    if (exists && Wrapper.hasFuse(child.fuses, "parentCannotControl")) {
      return yield* new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.FuseBurned({ detail: `${parts.name} burned \`parentCannotControl\`` }),
        ...l2.context,
        account: signer
      })
    }
    // The NameWrapper burns parent-controlled fuses only under a parent that cannot be unwrapped.
    if ((fuses & ~0xffff) !== 0 && !Wrapper.hasFuse(parentFuses, "cannotUnwrap")) {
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
