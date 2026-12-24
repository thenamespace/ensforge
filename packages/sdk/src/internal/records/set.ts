import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Address, getAddress, type Hex, isAddress, isAddressEqual } from "viem"

import type * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import { load } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import { parts as toParts } from "../name/parts.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { requestedResolver, requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import type { Operation } from "../permission/evaluate.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import type { RecordOperation } from "../permission/records.ts"
import { staleBy } from "../plan/earlier.ts"
import { make as makePlan } from "../plan/plan.ts"
import { writesRecords } from "../resolver/plannedRecords.ts"
import { on, type Reader } from "../rpc/reader.ts"
import { operationHandler } from "../write/erc7884.ts"
import type { ExplainInput } from "../write/explain.ts"
import type { PlanContext } from "../write/write.ts"
import { coinTypesOf, recordCalls, resolverCall } from "./write/calls.ts"
import {
  defaultRecordWarnings,
  holdsRecords,
  readWriteTarget,
  storedAbiContentTypes,
  unsupportedRecords
} from "./write/profiles.ts"

/**
 * How another write plans through `Records.set`: the operation its errors and plan name, and the records it copies from
 * the name's current resolver when it switches resolvers. `copy` reads with the reader that reaches that resolver.
 *
 * @internal
 */
export interface PlanExtension {
  readonly operation: string
  readonly copy?:
    | ((
      reader: Reader,
      from: Address,
      to: Address
    ) => Effect.Effect<
      { readonly records: Records.Changes; readonly warnings: ReadonlyArray<Plan.Warning> },
      EnsforgeError.EnsforgeError
    >)
    | undefined
}

const changesOf = (options: Records.set.Options): Records.Changes => ({
  texts: options.texts,
  addresses: options.addresses,
  contentHash: options.contentHash,
  abi: options.abi,
  pubkey: options.pubkey,
  nameRecord: options.nameRecord,
  interfaces: options.interfaces,
  data: options.data
})

// What the permission engine checks for the records written: one operation per setter, as the resolver authorizes it.
const recordOperations = Effect.fnUntraced(function*(
  options: Records.set.Options,
  abiTypes: ReadonlyArray<bigint>,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<RecordOperation>, InputError.InputError> {
  const coins = yield* coinTypesOf(options.addresses ?? {}, context)
  const operations: ReadonlyArray<RecordOperation> = [
    ...(options.clear === true ? [{ record: "link" } as const] : []),
    ...Arr.map(Object.keys(options.texts ?? {}), (key) => ({ record: "text", key }) as const),
    ...Arr.map(coins, ([coinType]) => ({ record: "address", coinType }) as const),
    ...(options.contentHash === undefined ? [] : [{ record: "contentHash" } as const]),
    ...(options.abi === undefined
      ? []
      : Arr.map(abiTypes, (contentType) => ({ record: "abi", contentType }) as const)),
    ...(options.pubkey === undefined ? [] : [{ record: "pubkey" } as const]),
    ...(options.nameRecord === undefined ? [] : [{ record: "name" } as const]),
    ...Arr.map(
      Object.keys(options.interfaces ?? {}),
      (id) => ({ record: "interface", interfaceId: id as Hex }) as const
    ),
    ...Arr.map(Object.keys(options.data ?? {}), (key) => ({ record: "data", key }) as const)
  ]

  // A lone clear on a PermissionedResolver also writes an empty `description` (`recordCalls`).
  return operations.length === 1 && options.clear === true
    ? [...operations, { record: "text", key: "description" }]
    : operations
})

const nothingToWrite = (options: Records.set.Options, context: EnsforgeError.Context) =>
  new InputError.InputError({
    reason: new InputError.InvalidRecordValue({
      input: options.name,
      record: "records",
      detail: "nothing to write: no records, `clear` or `resolver` were given"
    }),
    ...context
  })

/**
 * Plans `Records.set`: the records go to the name's resolver (or the one `resolver` names, which the name is then
 * pointed at) in one `multicall`, after the checks that refuse before signing: the name's state, the resolver's code
 * and profiles, and the signer's permission.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  given: Records.set.Options,
  { account, reader: ensReader, sender: routedSender }: PlanContext,
  extension: PlanExtension = { operation: "Records.set" }
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { operation } = extension
  let options = given
  const context = { ...ensReader.context, operation, ensName: options.name }
  const reader: Reader = { ...ensReader, context }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  let changes = changesOf(options)
  // Values are checked before any read: input the chain would never see fails without a request.
  const encoded = yield* recordCalls(parts, changes, { keying: "node" }, context)
  if (encoded.length === 0 && options.clear !== true && options.resolver === undefined) {
    return yield* nothingToWrite(options, context)
  }
  if (options.resolver !== undefined && options.resolver !== "default" && !isAddress(options.resolver)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({ input: options.resolver, detail: "the resolver is not an address" }),
      ...context
    })
  }

  // The registry holding the name knows its own resolver; the Universal Resolver would also return a wildcard, or
  // ENSv1's read-only bridge for names still on ENSv1.
  const loaded = yield* load(reader, parts)
  // A name in an L2 namespace takes its records on its L2, and a new resolver there for Basenames and Linea names.
  const l2Write = loaded.kind === "available" && (yield* l2LocationOf(reader, parts)) !== null
    ? yield* Effect.promise(() => import("../namespace/l2Write.ts"))
    : undefined
  const l2 = l2Write === undefined ? null : yield* l2Write.l2Target(reader, parts)
  if (l2 === null) yield* requireRegistered(reader, loaded)
  const fork = l2Write !== undefined && l2 !== null && options.resolver !== undefined
    ? yield* l2Write.forkOf(l2, "resolvers")
    : undefined

  let target = l2?.reader ?? reader
  const current = l2 === null ? loaded.state.resolver : l2.state.resolver
  let resolver = options.resolver === undefined
    ? current
    : l2Write !== undefined && l2 !== null && fork !== undefined
    ? yield* l2Write.forkResolver(l2, fork, options.resolver)
    : yield* requestedResolver(reader, loaded, options.resolver)
  if (resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
      ...target.context
    })
  }

  const switching = options.resolver !== undefined && (current === null || !isAddressEqual(current, resolver))
  const warnings: Array<Plan.Warning> = []
  // A copy is read off the resolver the name leaves, before anything is written.
  if (extension.copy !== undefined && switching && current !== null) {
    if (writesRecords(target, current, parts)) {
      return yield* staleBy(
        target,
        `an earlier write of the same send changes the records of ${parts.name} on ${current}, which this one copies; `
          + "send that one first, or write them with this one: `Records.set({ name, resolver, ... })`",
        current
      )
    }
    const copied = yield* extension.copy(target, current, resolver)
    options = { ...options, ...copied.records }
    changes = changesOf(options)
    warnings.push(...copied.warnings)
  }
  const resolverChange = !switching
    ? undefined
    : fork === undefined
    ? yield* setResolverCall(reader, loaded, resolver)
    : V1Calls.setResolver(fork.to, parts.node, resolver)
  const writeTarget = yield* readWriteTarget(target, resolver, parts.node)
  if (!writeTarget.deployed) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotDeployed({ resolver }),
      ...target.context
    })
  }

  // Switching to a resolver that already holds records for the name would merge the new ones into them, and on a
  // PermissionedResolver change every name linked to the same record set: start the name afresh unless `clear: false`.
  let clear = options.clear === true
  if (switching && options.clear === undefined) {
    const holds = yield* holdsRecords(target, resolver, parts, writeTarget)
    if (holds === undefined) {
      warnings.push({
        code: "RECORDS_MAY_REMAIN",
        message:
          `The new resolver may already hold records for ${parts.name}; it cannot clear them, so they stay next to these.`
      })
    }
    clear = holds === true
  }

  const abiTypes = options.abi === undefined
    ? []
    : options.abi.value === null && options.abi.contentType === undefined
    ? yield* storedAbiContentTypes(target, resolver, parts, writeTarget.keying)
    : [options.abi.contentType ?? BigInt(1)]
  const calls = yield* recordCalls(parts, changes, {
    keying: writeTarget.keying,
    clear,
    abiContentTypes: abiTypes
  }, context)
  const records = calls.length === 0 ? undefined : resolverCall(resolver, calls)

  // ERC-7884: a resolver may take record writes through its gateway, or on a contract of its choosing. ENS's own
  // resolvers never do.
  const { kind } = writeTarget.description
  const handler = records !== undefined && (kind === "extended" || kind === "custom")
    ? yield* operationHandler(target, resolver, records.data)
    : { _tag: "Unhandled" } as const
  if (handler._tag === "Onchain") {
    if (handler.chainId !== BigInt(target.chainId)) {
      target = yield* Effect.fromResult(on(target, Number(handler.chainId)))
      // A plan runs on one chain, and the name's registry is not on the handler's.
      if (resolverChange !== undefined) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "resolver",
            input: options.resolver,
            detail:
              `${resolver} takes record writes on chain ${handler.chainId}, so the records and the switch are two `
              + "writes; point the name at it with `Resolver.set` alone first, then write the records"
          }),
          ...context
        })
      }
    }
    resolver = handler.contract
  }

  if (handler._tag !== "Offchain") {
    const unsupported = writeTarget.description.authorization === "none"
      ? "record writes"
      : unsupportedRecords(writeTarget, changes, clear) ??
        (writeTarget.keying === "name" && options.pubkey !== undefined ? "public key records" : undefined)
    if (unsupported !== undefined) {
      return yield* new ResolverError.ResolverError({
        reason: new ResolverError.ResolverProfileUnsupported({ detail: `the resolver does not take ${unsupported}` }),
        ...target.context,
        contract: resolver
      })
    }
  }

  // The engine reads ENS's registries: an L2 name or an ERC-7884 gateway checks the signer itself.
  const operations: ReadonlyArray<Operation> = [
    ...(resolverChange === undefined ? [] : ["setResolver" as const]),
    ...(yield* recordOperations({ ...options, clear }, abiTypes, context))
  ]
  // On an L2 the resolver checks the signer itself; only the resolver switch is checked before signing.
  if (account !== undefined && l2Write !== undefined && l2 !== null && fork !== undefined && switching) {
    yield* l2Write.requireControl(l2.reader, fork, parts, account, "cannotSetResolver")
  }
  // ENS's registries and resolvers check the account the calls run as: a route's (`Write.via`), else the signer.
  const sender = l2 === null && handler._tag === "Unhandled" ? (yield* routedSender) ?? account : undefined
  if (sender !== undefined) {
    yield* authorize(
      { ...reader, context: { ...context, account: sender } },
      loaded,
      sender,
      operations,
      switching ? { address: resolver, description: writeTarget.description } : undefined
    )
  }

  if (records !== undefined && resolverChange === undefined && !clear && handler._tag === "Unhandled") {
    warnings.push(...yield* defaultRecordWarnings(target, resolver, parts, writeTarget))
  }

  // Records go to the new resolver before the name points at it, so a failed or rejected write never leaves the
  // name on an empty resolver.
  const steps: Array<Plan.Step> = []
  if (records !== undefined && handler._tag === "Offchain") {
    steps.push({
      id: "records",
      description: "Set records through the resolver's gateway",
      calls: [],
      offchain: handler.write
    })
  }
  const stepCalls = [
    ...(records === undefined || handler._tag === "Offchain" ? [] : [{ ...records, to: resolver }]),
    ...(resolverChange === undefined ? [] : [resolverChange])
  ]
  if (stepCalls.length > 0) {
    steps.push({
      id: steps.length === 0 ? "records" : "resolver",
      description: resolverChange === undefined
        ? "Set records"
        : stepCalls.length > 1
        ? "Set records and resolver"
        : "Set resolver",
      calls: stepCalls
    })
  }
  if (steps.length === 0) {
    return yield* options.resolver === undefined ? nothingToWrite(options, context) : new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "resolver",
        input: options.resolver,
        detail: `${parts.name} already uses this resolver, and there are no records to write`
      }),
      ...context
    })
  }

  return makePlan({
    operation,
    chainId: target.chainId,
    account,
    steps,
    warnings,
    touches: { names: [parts.name], addresses: [] }
  })
})

/**
 * Explains a record write the resolver reverted without a reason: the name expired, or the signer may not write
 * those records (on the resolver it switches to, when it does). Only for names in ENS's registries.
 *
 * @internal
 */
export const explainRevert = (options: Records.set.Options) =>
(
  input: ExplainInput
): Effect.Effect<Option.Option<AuthorizationError.AuthorizationError | NameError.NameError>> => {
  const { context, reader, revert } = input
  if (revert.errorName !== undefined || reader.chainId !== reader.ens.chain.id) return Effect.succeedNone

  const resolver: Address | undefined = options.resolver === "default"
    ? reader.ens.deployment.v1?.contracts.publicResolver
    : options.resolver !== undefined && isAddress(options.resolver)
    ? getAddress(options.resolver)
    : undefined

  return recordOperations(options, options.abi === undefined ? [] : [options.abi.contentType ?? BigInt(1)], context)
    .pipe(
      Effect.flatMap((operations) =>
        permissionExplainer(
          options.name,
          [...(options.resolver === undefined ? [] : ["setResolver" as const]), ...operations],
          resolver === undefined ? undefined : { address: resolver }
        )(input)
      ),
      Effect.orElseSucceed(Option.none)
    )
}
