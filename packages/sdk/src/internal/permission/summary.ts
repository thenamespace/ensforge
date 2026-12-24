import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, isHex, size } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Permission from "../../Permission.ts"
import type * as Records from "../../Records.ts"
import * as WalletError from "../../WalletError.ts"
import * as Wrapper from "../../Wrapper.ts"
import { requireAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import type { RegistryState } from "../name/state.ts"
import { coinTypesOf } from "../records/write/calls.ts"
import * as Reader from "../rpc/reader.ts"
import { checkLoaded, explainDenied, managerCheck } from "./check.ts"
import type { Check, NameOperation, Operation } from "./evaluate.ts"
import type { RecordOperation } from "./records.ts"

/**
 * Every name operation, in the order `Permission.get` reports them.
 *
 * @internal
 */
export const nameOperations: ReadonlyArray<Permission.NameOperation> = [
  "setResolver",
  "setTtl",
  "transfer",
  "approve",
  "setManager",
  "reclaim",
  "clearRecord",
  "manageSubnames",
  "setSubregistry",
  "unregister",
  "renew",
  "unwrap",
  "burnFuses"
]

const invalid = (context: EnsforgeError.Context, argument: string, input: unknown, detail: string) =>
  new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, input, detail }), ...context })

/**
 * The engine's operation for a public one: coins become coin types, an ABI record defaults to JSON (content type 1).
 * Fails with `InputError` for an unknown operation, coin or interface ID.
 *
 * @internal
 */
export const toOperation = Effect.fnUntraced(function*(
  operation: Permission.Operation,
  context: EnsforgeError.Context
): Effect.fn.Return<Operation, InputError.InputError> {
  if (typeof operation === "string") {
    if (nameOperations.includes(operation)) return operation as NameOperation

    return yield* invalid(context, "operation", operation, "it is no operation the permission engine checks")
  }

  switch (operation.record) {
    case "address": {
      const [entry] = yield* coinTypesOf({ [String(operation.coin)]: null }, context)

      return { record: "address", coinType: (entry as readonly [bigint, string | null])[0] }
    }
    case "abi":
      return { record: "abi", contentType: operation.contentType ?? BigInt(1) }
    case "interface":
      if (!isHex(operation.interfaceId, { strict: true }) || size(operation.interfaceId) !== 4) {
        return yield* invalid(context, "interfaceId", operation.interfaceId, "an interface ID is 4 bytes of hex")
      }

      return { record: "interface", interfaceId: operation.interfaceId }
    case "text":
    case "data":
      return { record: operation.record, key: operation.key }
    case "contentHash":
    case "name":
    case "pubkey":
    case "link":
      return { record: operation.record }
  }
})

/**
 * The public answer for one of the engine's checks. A denied check's `error` is the one the write fails with before
 * signing (`explainDenied`), so `Permission.check` and a refused write give the same reason.
 *
 * @internal
 */
export const toCheck = (check: Check, context: EnsforgeError.Context): Permission.Check => {
  switch (check._tag) {
    case "Allowed":
      return { allowed: true, via: check.authority, contract: check.contract, resource: check.resource ?? null }
    case "Denied": {
      const { reason } = check
      const error = Option.getOrNull(explainDenied([check], context))

      return {
        allowed: false,
        contract: check.contract,
        resource: reason._tag === "MissingRoles" ? reason.resource ?? null : null,
        missing: reason._tag === "MissingRoles" ? reason.roleNames : [],
        error,
        detail: error?.message ?? null
      }
    }
    case "Unsupported":
      return { allowed: false, contract: null, resource: null, missing: [], error: null, detail: check.detail }
    case "Unknown":
      return {
        allowed: null,
        contract: check.contract,
        detail: "the resolver's permission model cannot be read"
      }
  }
}

/**
 * The engine's answer as the writes see it: a name resolution does not reach (an ENSv1 name ENSv2 does not route to)
 * keeps its control, but writes refuse its resolver and records as `NameUnreachable`, which would serve no one.
 *
 * @internal
 */
export const asWritten = (state: RegistryState, operation: Operation, check: Check): Check =>
  state.status === "registered" && !state.reachable && (operation === "setResolver" || typeof operation !== "string")
    ? { _tag: "Unsupported", detail: "resolution does not reach the name" }
    : check

// The account to check: the option, else the client's signer.
const accountOf = (
  ens: Ensforge.Ensforge,
  account: string | undefined,
  context: EnsforgeError.Context
): Result.Result<Address, InputError.InputError | WalletError.WalletError> => {
  if (account !== undefined) return requireAddress(account, "account", context)
  if (ens.account !== undefined) return Result.succeed(ens.account)

  return Result.fail(new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}), ...context }))
}

const setup = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Ensforge.Ensforge.ReadOptions & { readonly name: string; readonly account?: Address | undefined },
  operation: string
) {
  const parts = yield* Effect.fromResult(toParts(options.name, { operation, ensName: options.name }))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation, ensName: parts.name }))
  const account = yield* Effect.fromResult(accountOf(ens, options.account, reader.context))
  const loaded = yield* load(reader, parts)

  return { reader: { ...reader, context: { ...reader.context, account } }, account, loaded }
})

/** @internal */
export const check = Effect.fn("Permission.check")(function*(
  ens: Ensforge.Ensforge,
  options: Permission.check.Parameters
): Effect.fn.Return<Permission.Check, EnsforgeError.EnsforgeError> {
  const { reader, account, loaded } = yield* setup(ens, options, "Permission.check")
  const operation = yield* toOperation(options.operation, reader.context)
  // `setManager` is answered as `Name.setManager` takes it: by the registrant's reclaim when it may.
  const checks = yield* checkLoaded(
    reader,
    loaded,
    account,
    operation === "setManager" ? ["reclaim", "setManager"] : [operation]
  )
  const result = operation === "setManager"
    ? managerCheck(loaded.state.registrant, checks[0], checks[1]).check
    : checks[0]

  return toCheck(asWritten(loaded.state, operation, result as Check), reader.context)
})

/**
 * The record operations a selection asks about, each with the summary entry it answers: a record, or a key of one.
 *
 * @internal
 */
export const selectionOperations = Effect.fnUntraced(function*(
  selection: Records.Selection,
  context: EnsforgeError.Context
): Effect.fn.Return<
  ReadonlyArray<readonly [keyof Records.Selection, string | undefined, RecordOperation]>,
  InputError.InputError
> {
  // One coin at a time: an object keyed by coin puts integer-like keys first, out of the selection's order.
  const addresses = yield* Effect.forEach(
    selection.addresses ?? [],
    (coin) =>
      Effect.map(toOperation({ record: "address", coin }, context), (operation) => [String(coin), operation] as const)
  )
  const abiTypes = selection.abi === undefined
    ? []
    : selection.abi === true
    ? [BigInt(1)]
    : Arr.filter(
      Arr.map(Arr.range(0, 255), (bit) => BigInt(1) << BigInt(bit)),
      (type) => typeof selection.abi === "object" && (selection.abi.contentTypes & type) !== BigInt(0)
    )
  const interfaces = yield* Effect.forEach(
    selection.interfaces ?? [],
    (interfaceId) => toOperation({ record: "interface", interfaceId }, context)
  )

  return [
    ...Arr.map(selection.texts ?? [], (key) => ["texts", key, { record: "text", key }] as const),
    ...Arr.map(addresses, ([coin, operation]) => ["addresses", coin, operation as RecordOperation] as const),
    ...(selection.contentHash === true ? [["contentHash", undefined, { record: "contentHash" }] as const] : []),
    ...Arr.map(abiTypes, (contentType) => ["abi", undefined, { record: "abi", contentType }] as const),
    ...(selection.pubkey === true ? [["pubkey", undefined, { record: "pubkey" }] as const] : []),
    ...(selection.nameRecord === true ? [["nameRecord", undefined, { record: "name" }] as const] : []),
    ...Arr.map(
      interfaces,
      (operation, index) => ["interfaces", selection.interfaces?.[index], operation as RecordOperation] as const
    ),
    ...Arr.map(selection.data ?? [], (key) => ["data", key, { record: "data", key }] as const)
  ]
})

// Several checks answering one entry, such as an ABI record's content types: allowed when all are, unknown when one
// is and none is denied.
const combined = (checks: ReadonlyArray<Permission.Check>): boolean | null =>
  Arr.some(checks, (check) => check.allowed === false)
    ? false
    : Arr.some(checks, (check) => check.allowed === null)
    ? null
    : true

/** @internal */
export const get = Effect.fn("Permission.get")(function*(
  ens: Ensforge.Ensforge,
  options: Permission.get.Parameters
): Effect.fn.Return<Permission.Summary, EnsforgeError.EnsforgeError> {
  const { reader, account, loaded } = yield* setup(ens, options, "Permission.get")
  const records = options.records === undefined ? [] : yield* selectionOperations(options.records, reader.context)

  const operations = [...nameOperations, ...Arr.map(records, ([, , operation]) => operation)]
  const results = Arr.map(
    yield* checkLoaded(reader, loaded, account, operations),
    (result, index) => asWritten(loaded.state, operations[index] as Operation, result)
  )
  const checks = Arr.map(results, (result) => toCheck(result, reader.context))
  const can = Object.fromEntries(
    Arr.map(nameOperations, (operation, index) => [operation, checks[index]?.allowed ?? null])
  ) as Record<Permission.NameOperation, boolean | null>
  const manager = managerCheck(
    loaded.state.registrant,
    results[nameOperations.indexOf("reclaim")],
    results[nameOperations.indexOf("setManager")]
  ).check
  can.setManager = manager === undefined ? null : toCheck(manager, reader.context).allowed

  const recordChecks = checks.slice(nameOperations.length)
  const entries = new Map<keyof Records.Selection, Array<readonly [string | undefined, Permission.Check]>>()
  for (const [index, [field, key]] of records.entries()) {
    entries.set(field, [...entries.get(field) ?? [], [key, recordChecks[index] as Permission.Check]])
  }
  const access = Object.fromEntries(
    Arr.map([...entries], ([field, answers]) => [
      field,
      answers[0]?.[0] === undefined
        ? combined(Arr.map(answers, ([, answer]) => answer))
        : Object.fromEntries(Arr.map(answers, ([key, answer]) => [key, answer.allowed]))
    ])
  ) as Permission.RecordAccess

  return {
    account,
    status: loaded.state.status,
    can,
    ...(options.records === undefined ? {} : { records: access }),
    fuses: Wrapper.decodeFuses(loaded.state.wrapped ? loaded.data.v1?.wrapper.fuses ?? 0 : 0)
  }
})
