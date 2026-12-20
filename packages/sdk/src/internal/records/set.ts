import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Address, getAddress, type Hex, isAddress, isAddressEqual } from "viem"

import type * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import { load } from "../name/load.ts"
import { l2LocationOf } from "../name/location.ts"
import { type Parts, parts as toParts } from "../name/parts.ts"
import { requestedResolver, requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import type { Operation } from "../permission/evaluate.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import type { RecordOperation } from "../permission/records.ts"
import { make as makePlan } from "../plan/plan.ts"
import { on, type Reader } from "../rpc/reader.ts"
import { operationHandler } from "../write/erc7884.ts"
import type { ExplainInput } from "../write/explain.ts"
import type { PlanContext } from "../write/write.ts"
import { coinTypesOf, recordCalls, resolverCall } from "./write/calls.ts"
import { holdsRecords, readWriteTarget, storedAbiContentTypes, unsupportedRecords } from "./write/profiles.ts"

const operation = "Records.set"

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

// Where the records go when the name lives in an L2 namespace: its resolver on the L2, read there.
const l2Target = Effect.fnUntraced(function*(reader: Reader, parts: Parts, options: Records.set.Options) {
  const location = yield* l2LocationOf(reader, parts)
  if (location === null) return null
  if (options.resolver !== undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({
        feature: "Changing the resolver of an L2 name",
        detail: "write the records to its current resolver, without `resolver`"
      }),
      ...reader.context,
      chainId: location.chainId
    })
  }

  const l2 = yield* Effect.fromResult(on(reader, location.chainId))
  const { readL2State } = yield* Effect.promise(() => import("../namespace/l2State.ts"))
  const state = yield* readL2State(l2, location, parts)
  if (state.status !== "registered") {
    return yield* new NameError.NameError({
      reason: state.status === "grace" || state.status === "expired"
        ? new NameError.NameExpired(state.expiry === null ? {} : { expiry: state.expiry })
        : new NameError.NameNotRegistered({ detail: `on chain ${location.chainId}` }),
      ...l2.context
    })
  }

  return { reader: l2, resolver: state.resolver }
})

/**
 * Plans `Records.set`: the records go to the name's resolver (or the one `resolver` names, which the name is then
 * pointed at) in one `multicall`, after the checks that refuse before signing: the name's state, the resolver's code
 * and profiles, and the signer's permission.
 *
 * @internal
 */
export const plan = Effect.fnUntraced(function*(
  options: Records.set.Options,
  { account, reader: ensReader }: PlanContext
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const context = { ...ensReader.context, operation, ensName: options.name }
  const reader: Reader = { ...ensReader, context }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const changes = changesOf(options)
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
  const l2 = loaded.kind === "available" ? yield* l2Target(reader, parts, options) : null
  if (l2 === null) yield* requireRegistered(reader, loaded)

  let target = l2?.reader ?? reader
  const current = l2 === null ? loaded.state.resolver : l2.resolver
  let resolver = options.resolver === undefined ? current : yield* requestedResolver(reader, loaded, options.resolver)
  if (resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts.name }),
      ...target.context
    })
  }

  const switching = options.resolver !== undefined && (current === null || !isAddressEqual(current, resolver))
  const resolverChange = switching ? yield* setResolverCall(reader, loaded, resolver) : undefined
  const writeTarget = yield* readWriteTarget(target, resolver, parts.node)
  if (!writeTarget.deployed) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotDeployed({ resolver }),
      ...target.context
    })
  }

  // Switching to a resolver that already holds records for the name would merge the new ones into them, and on a
  // PermissionedResolver change every name linked to the same record set: start the name afresh unless `clear: false`.
  const warnings: Array<Plan.Warning> = []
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
  if (account !== undefined && l2 === null && handler._tag === "Unhandled") {
    yield* authorize(
      { ...reader, context: { ...context, account } },
      loaded,
      account,
      operations,
      switching ? { address: resolver, description: writeTarget.description } : undefined
    )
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
  if (steps.length === 0) return yield* nothingToWrite(options, context)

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
