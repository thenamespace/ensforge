import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import { type Address, getAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Indexer from "../../Indexer.ts"
import type * as Permission from "../../Permission.ts"
import type * as Records from "../../Records.ts"
import * as Wrapper from "../../Wrapper.ts"
import { nonZero, requireAddress, sameAddress } from "../address.ts"
import { predictAddress } from "../hca/account.ts"
import { requireHca } from "../hca/deployment.ts"
import { callIndexer } from "../indexer/call.ts"
import { load, type Loaded } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { describe, type Description } from "../resolver/describe.ts"
import { namesOf } from "../role/table.ts"
import { readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { managerCheck } from "./check.ts"
import { type Check, evaluate, type NameOperation, type Operation } from "./evaluate.ts"
import { type Facts, readFacts, resolverOwner } from "./facts.ts"
import { type Action, type Place, reasonOf, type RegistryAction, ruleOf } from "./reasons.ts"
import type { RecordOperation } from "./records.ts"
import { asWritten, nameOperations, selectionOperations, toCheck } from "./summary.ts"

// The records explained when none are asked for: one of each kind apps show most.
const defaultRecords: Records.Selection = { texts: ["avatar"], addresses: ["eth"], contentHash: true }

/**
 * The name actions that apply to a name, in the order the explanation lists them.
 *
 * @internal
 */
export const actionsFor = (loaded: Loaded): ReadonlyArray<NameOperation | RegistryAction> => {
  const { state } = loaded
  if (state.registry === null) return []
  if (state.protocol === "v2") {
    return [
      "transfer",
      "setResolver",
      "setSubregistry",
      "unregister",
      "renew",
      "grantRoles",
      "createSubnames",
      "upgradeRegistry"
    ]
  }
  if (state.wrapped) {
    return [
      "transfer",
      "approve",
      "setResolver",
      "setTtl",
      "manageSubnames",
      "renew",
      "burnFuses",
      "unwrap",
      "clearRecord"
    ]
  }

  return state.registrant === null
    ? ["transfer", "setResolver", "setTtl", "manageSubnames", "clearRecord"]
    : ["transfer", "approve", "reclaim", "setManager", "setResolver", "setTtl", "manageSubnames", "clearRecord"]
}

// The public form of a record operation, keyed as the selection gave it.
const toPublicRecord = (operation: RecordOperation, key: string | undefined): Permission.RecordOperation => {
  switch (operation.record) {
    case "address":
      return { record: "address", coin: key ?? operation.coinType }
    case "abi":
      return { record: "abi", contentType: operation.contentType }
    default:
      return operation
  }
}

const addAll = (into: Map<string, Address>, addresses: ReadonlyArray<Address | null | undefined>) => {
  for (const address of addresses) {
    const known = nonZero(address)
    if (known !== null) into.set(getAddress(known), getAddress(known))
  }
}

// Every page of an indexer list.
const pages = Effect.fnUntraced(function*<M extends "getPermissions" | "getResolverRoles">(
  ens: Ensforge.Ensforge,
  method: M,
  query: Indexer.Indexer.Queries[M],
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<Indexer.Indexer.Answers[M]["items"][number]>, EnsforgeError.EnsforgeError> {
  const items: Array<Indexer.Indexer.Answers[M]["items"][number]> = []
  let cursor: string | undefined
  do {
    const page = yield* callIndexer(ens, method, { ...query, limit: 200, cursor }, context)
    items.push(...page.items)
    cursor = page.hasMore && page.cursor !== null ? page.cursor : undefined
  } while (cursor !== undefined)

  return items
})

// The accounts the indexer lists with permissions over the name: on its token and its registry's root, at its
// subregistry's root, and on its PermissionedResolver for this name or at the resolver's root. It only nominates.
const indexed = Effect.fnUntraced(function*(reader: Reader.Reader, loaded: Loaded, roles: boolean) {
  const { state } = loaded
  const name = loaded.data.parts.name
  const context = { ...reader.context, ensName: name }

  const { onName, onSubregistry, onResolver } = yield* Effect.all({
    onName: pages(reader.ens, "getPermissions", { name }, context),
    onSubregistry: state.protocol === "v2" && state.subregistry !== null
      ? pages(
        reader.ens,
        "getPermissions",
        { registry: { chainId: reader.chainId, address: state.subregistry } },
        context
      )
      : Effect.succeed([]),
    onResolver: roles && state.resolver !== null
      ? pages(reader.ens, "getResolverRoles", { chainId: reader.chainId, address: state.resolver }, context)
      : Effect.succeed([])
  }, { concurrency: "unbounded" })

  return [
    ...Arr.map(onName, (row) => row.address),
    ...Arr.map(Arr.filter(onSubregistry, (row) => row.scope === "root"), (row) => row.address),
    ...Arr.map(Arr.filter(onResolver, (row) => row.name === null || row.name === name), (row) => row.address)
  ]
})

// One account's answer for each action: the engine's checks, plus the roles it holds at the subregistry's root and the
// admin roles it holds on the name.
const answersOf = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  loaded: Loaded,
  account: Address,
  actions: ReadonlyArray<Action>,
  description: Description | undefined
) {
  const { state } = loaded
  const operations: ReadonlyArray<Operation> = [
    ...nameOperations,
    ...Arr.filter(actions, (action): action is RecordOperation => typeof action !== "string")
  ]
  const subregistry = state.protocol === "v2" ? state.subregistry : null

  const { facts, subregistryRoles } = yield* Effect.all({
    facts: readFacts(
      reader,
      loaded,
      account,
      operations,
      state.resolver === null ? undefined : { address: state.resolver, description }
    ),
    subregistryRoles: subregistry === null ? Effect.succeed(BigInt(0)) : readContract(reader, {
      address: subregistry,
      abi: Abis.v2.permissionedRegistry,
      functionName: "roles",
      args: [BigInt(0), account],
      contractKind: "registry"
    })
  }, { concurrency: "unbounded" })

  const checks = new Map(
    Arr.map(operations, (operation) => [operation, asWritten(state, operation, evaluate(facts, operation))])
  )
  const administered = namesOf((facts.roles & Roles.enhancedAccessControl.adminRoles) >> BigInt(128), "registry")

  return Arr.map(actions, (action): readonly [Check, string] => {
    if (typeof action !== "string") return [checks.get(action) as Check, ""]

    switch (action) {
      case "setManager":
        return [managerCheck(state.registrant, checks.get("reclaim"), checks.get("setManager")).check as Check, ""]
      case "createSubnames":
        return [subregistryCheck(subregistry, subregistryRoles, "registrar"), ""]
      case "upgradeRegistry":
        return [subregistryCheck(subregistry, subregistryRoles, "upgrade"), ""]
      case "grantRoles":
        return [grantCheck(facts), administered.join(", ")]
      default:
        return [checks.get(action) as Check, ""]
    }
  })
})

// A role the name's subregistry checks at its root.
const subregistryCheck = (subregistry: Address | null, held: bigint, role: "registrar" | "upgrade"): Check => {
  if (subregistry === null) {
    return { _tag: "Unsupported", detail: "the name has no subregistry: attach one with setSubregistry first" }
  }
  if ((held & Roles.registry[role]) !== BigInt(0)) return { _tag: "Allowed", authority: "roles", contract: subregistry }

  return {
    _tag: "Denied",
    contract: subregistry,
    reason: new AuthorizationError.MissingRoles({
      roles: Roles.registry[role],
      roleNames: [role],
      detail: "it is checked at the root of the name's subregistry"
    })
  }
}

// ENSv2 `grantRoles` and `revokeRoles` on the name's token: the admin role of each role, on the token or at the root.
const grantCheck = (facts: Facts): Check => {
  const { state } = facts
  if (state.status !== "registered") return { _tag: "Unsupported", detail: `the name is ${state.status}` }
  if (state.registry === null) return { _tag: "Unsupported", detail: "no registry holds the name" }

  const { adminRoles } = Roles.enhancedAccessControl
  if ((facts.roles & adminRoles) === BigInt(0)) {
    return {
      _tag: "Denied",
      contract: state.registry,
      reason: new AuthorizationError.MissingRoles({
        roles: adminRoles,
        roleNames: [],
        detail: "it holds no admin role on the name's token or at the root of its registry"
      })
    }
  }

  return {
    _tag: "Allowed",
    authority: "roles",
    contract: state.registry,
    resource: (facts.rootRoles & adminRoles) !== BigInt(0) ? undefined : state.resource ?? undefined
  }
}

const authorityOrder: ReadonlyArray<Permission.Authority> = ["owner", "approved", "operator", "delegate", "roles"]

const holderOrder = Order.mapInput(Order.Number, (holder: Permission.Holder) => authorityOrder.indexOf(holder.via))

// The account's own answer, and why. When only its HCA may act, the answer says so: the write goes through `Hca.route`.
const accountAnswer = (
  place: Place,
  action: Action,
  check: Check,
  administered: string,
  hca: readonly [Address, Check, string] | undefined,
  context: EnsforgeError.Context
): Permission.AccountCheck => {
  const answer = toCheck(check, context)
  if (check._tag === "Allowed") return { ...answer, reason: reasonOf(place, action, check, administered), hca: null }
  if (hca !== undefined && hca[1]._tag === "Allowed") {
    return {
      ...answer,
      reason: `Its HCA ${hca[0]} ${reasonOf(place, action, hca[1], hca[2])}: send the write through Hca.route.`,
      hca: hca[0]
    }
  }

  return { ...answer, reason: answer.allowed === true ? "" : answer.detail ?? "", hca: null }
}

// Why no one may perform an action: a reason that holds for every account, such as a burned fuse.
const blockedBy = (checks: ReadonlyArray<Check>): string | null => {
  if (Arr.some(checks, (check) => check._tag === "Allowed")) return null

  const first = checks[0]
  if (first === undefined) return null
  if (first._tag === "Unsupported") return first.detail
  if (
    first._tag === "Denied" && (first.reason._tag === "FuseBurned" || first.reason._tag === "TransferDisallowed")
  ) {
    return first.reason.message
  }

  return null
}

/** @internal */
export const explain = Effect.fn("Permission.explain")(function*(
  ens: Ensforge.Ensforge,
  options: Permission.explain.Parameters
): Effect.fn.Return<Permission.Explanation, EnsforgeError.EnsforgeError> {
  const operation = "Permission.explain"
  const parts = yield* Effect.fromResult(toParts(options.name, { operation, ensName: options.name }))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation, ensName: parts.name }))
  const account = options.account === undefined
    ? null
    : yield* Effect.fromResult(requireAddress(options.account, "account", reader.context))
  const indexer = options.holders === undefined ? ens.config.indexer !== undefined : options.holders === "indexer"
  const hcaContracts = requireHca(ens, ens.chain.id)
  const hca = account === null || Result.isFailure(hcaContracts) ? null : predictAddress(hcaContracts.success, account)

  const { loaded, records } = yield* Effect.all({
    loaded: load(reader, parts),
    records: selectionOperations(options.records ?? defaultRecords, reader.context)
  }, { concurrency: "unbounded" })
  const { state } = loaded
  const description = state.resolver === null ? undefined : yield* describe(reader, state.resolver, parts.node)
  const actions: ReadonlyArray<Action> = state.registry === null
    ? []
    : [...actionsFor(loaded), ...Arr.map(records, ([, , record]) => record)]

  const candidates = new Map<string, Address>()
  const approved = state.protocol === "v1" && state.registrant !== null && state.tokenId !== null &&
      ens.deployment.v1 !== undefined
    ? yield* readContract(reader, {
      address: ens.deployment.v1.contracts.baseRegistrar,
      abi: Abis.v1.baseRegistrar,
      functionName: "getApproved",
      args: [state.tokenId],
      contractKind: "registrar"
    })
    : null
  addAll(candidates, [
    state.owner,
    state.manager,
    state.registrant,
    approved,
    description === undefined ? null : resolverOwner(reader, loaded, description),
    account,
    hca
  ])
  if (indexer && actions.length > 0) {
    addAll(candidates, yield* indexed(reader, loaded, description?.authorization === "roles"))
  }

  const answers = new Map(
    yield* Effect.forEach(
      [...candidates.values()],
      (candidate) =>
        Effect.map(
          answersOf(reader, loaded, candidate, actions, description),
          (answer) => [candidate, answer] as const
        ),
      { concurrency: "unbounded" }
    )
  )

  const place: Place = {
    state,
    nameWrapper: ens.deployment.v1?.contracts.nameWrapper ?? null,
    baseRegistrar: ens.deployment.v1?.contracts.baseRegistrar ?? null,
    authorization: description?.authorization ?? null
  }
  const keys = Arr.map(records, ([, key]) => key)
  const recordCount = actions.length - records.length

  return {
    name: parts.name,
    status: state.status,
    protocol: state.protocol,
    wrapped: state.wrapped,
    fuses: Wrapper.decodeFuses(state.wrapped ? loaded.data.v1?.wrapper.fuses ?? 0 : 0),
    holdersFrom: indexer ? "indexer" : "chain",
    account,
    hca,
    actions: Arr.map(actions, (action, index) => {
      const checks = Arr.map(
        [...answers],
        ([address, answer]) => [address, ...answer[index] as readonly [Check, string]] as const
      )
      const holders = Arr.filterMap(checks, ([address, check, administered]) =>
        check._tag === "Allowed"
          ? Result.succeed({
            address,
            via: check.authority,
            resource: check.resource ?? null,
            reason: reasonOf(place, action, check, administered)
          })
          : Result.failVoid)
      const own = account === null ? undefined : checks.find(([address]) => sameAddress(address, account))
      const throughHca = hca === null ? undefined : checks.find(([address]) => sameAddress(address, hca))
      const publicAction: Permission.Action = typeof action === "string"
        ? action
        : toPublicRecord(action, keys[index - recordCount])
      const contract = Arr.findFirst(Arr.map(checks, ([, check]) => check), (check) => check._tag !== "Unsupported")

      return {
        action: publicAction,
        rule: ruleOf(place, action),
        contract: contract._tag === "Some" && "contract" in contract.value ? contract.value.contract : null,
        blocked: blockedBy(Arr.map(checks, ([, check]) => check)),
        holders: Arr.sort(holders, holderOrder),
        account: own === undefined ? null : accountAnswer(place, action, own[1], own[2], throughHca, reader.context)
      }
    })
  }
})
