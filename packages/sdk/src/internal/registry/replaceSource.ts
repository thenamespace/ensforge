import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Semaphore from "effect/Semaphore"
import { type Address, hexToBigInt, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import * as InputError from "../../InputError.ts"
import type { Grant } from "../grants.ts"
import { callIndexer } from "../indexer/call.ts"
import { type Parts, partsOf } from "../name/parts.ts"
import { namesOf } from "../role/table.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { ownRoles } from "./ownRoles.ts"

/** @internal */
export const registryStatus = { reserved: 1, registered: 2 } as const
// Admin roles sit 128 bits above their roles. On a name, an account may grant only the roles whose admin it holds, never
// an admin role: only `register` gives one, to the owner.
const adminBits = Roles.enhancedAccessControl.allRoles & ~((BigInt(1) << BigInt(128)) - BigInt(1))

/**
 * One subname of the registry being replaced, as the copy registers it again.
 *
 * @internal
 */
export interface Subname {
  readonly label: string
  readonly labelId: bigint
  readonly status: "registered" | "reserved"
  readonly owner: Address
  readonly expiry: bigint
  readonly resolver: Address
  readonly subregistry: Address
  readonly grants: ReadonlyArray<Grant>
}

/**
 * What a replacement copies from the registry it leaves: who holds its root roles, and its live subnames.
 *
 * @internal
 */
export interface Source {
  readonly rootGrants: ReadonlyArray<Grant>
  readonly subnames: ReadonlyArray<Subname>
}

const addressesOf = (rows: ReadonlyArray<IndexerModel.PermissionRow>): ReadonlyArray<Address> =>
  Arr.dedupeWith(Arr.map(rows, (row) => row.address), (a, b) => isAddressEqual(a, b))

// Every page of an indexer list.
const collect = <A>(
  page: (cursor: string | undefined) => Effect.Effect<
    { readonly items: ReadonlyArray<A>; readonly cursor: string | null; readonly hasMore: boolean },
    EnsforgeError.EnsforgeError
  >
): Effect.Effect<ReadonlyArray<A>, EnsforgeError.EnsforgeError> =>
  Effect.gen(function*() {
    const items: Array<A> = []
    let cursor: string | undefined
    do {
      const answer = yield* page(cursor)
      items.push(...answer.items)
      cursor = answer.hasMore && answer.cursor !== null ? answer.cursor : undefined
    } while (cursor !== undefined)

    return items
  })

/**
 * The roles each account holds on `resource` (`0n` for the root, else a label's ID) of `registry`, without the ones
 * it holds none of.
 *
 * @internal
 */
export const rolesOf = (
  reader: Reader,
  registry: Address,
  resource: bigint,
  accounts: ReadonlyArray<Address>
): Effect.Effect<ReadonlyArray<bigint>, EnsforgeError.EnsforgeError> =>
  Effect.forEach(
    accounts,
    (account) =>
      readContract(reader, {
        address: registry,
        abi: Abis.v2.permissionedRegistry,
        contractKind: "registry",
        functionName: "roles",
        args: [resource, account]
      }),
    { concurrency: "unbounded" }
  )

/**
 * Who holds roles on `resource`, as `grants`, from the indexer's candidates read on chain. The holders must add up to
 * the registry's assignee counts, else the indexer missed one: `IndexerBehind`. An approved operator reads with its
 * owner's roles merged in: only its own are its grant (`ownRoles`).
 */
const holdersOf = Effect.fnUntraced(function*(
  reader: Reader,
  registry: Address,
  resource: bigint,
  listed: ReadonlyArray<Address>,
  owner: Address | null
): Effect.fn.Return<ReadonlyArray<Grant>, EnsforgeError.EnsforgeError> {
  const contract = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

  const candidates = owner === null || Arr.some(listed, (account) => isAddressEqual(account, owner))
    ? listed
    : [...listed, owner]

  const { counts, roles, operators } = yield* Effect.all({
    counts: Effect.map(
      readContract(reader, {
        ...contract,
        functionName: "getAssigneeCount",
        args: [resource, Roles.enhancedAccessControl.allRoles]
      }),
      ([counts]) => counts
    ),
    roles: rolesOf(reader, registry, resource, candidates),
    operators: Effect.forEach(candidates, (account) =>
      owner === null || isAddressEqual(owner, account)
        ? Effect.succeed(false)
        : readContract(reader, { ...contract, functionName: "isApprovedForAll", args: [owner, account] }), {
      concurrency: "unbounded"
    })
  }, { concurrency: "unbounded" })
  const ownerRoles = owner === null
    ? BigInt(0)
    : roles[candidates.findIndex((account) => isAddressEqual(account, owner))] ?? BigInt(0)

  const own = ownRoles({ read: roles, operators, ownerRoles, counts })
  if (Result.isSuccess(own)) {
    return Arr.filter(
      Arr.map(candidates, (account, index) => ({ account, roleBitmap: own.success[index] ?? BigInt(0) })),
      (grant) => grant.roleBitmap !== BigInt(0)
    )
  }

  return yield* new IndexerError.IndexerError({
    reason: new IndexerError.IndexerBehind({
      indexer: reader.ens.config.indexer?.id,
      detail: own.failure === "unlisted"
        ? `it does not list every account holding roles in ${registry}`
        : `some of ${owner}'s operators also hold its roles in ${registry} themselves, which the chain does not tell `
          + "apart: revoke their approvals first"
    }),
    ...reader.context,
    contract: registry
  })
})

/**
 * Reads what replacing `old`, the subregistry of `parts`, copies: the indexer nominates the subnames and role holders,
 * and every value the copy writes is read on chain. Reserved subnames are kept, expired and unregistered ones dropped.
 *
 * **Details**
 *
 * A subname known only by its hash is registered again by its text, which the LabelStore may hold; one nobody knows
 * fails with `InvalidArgument`. Another account than a subname's owner holding admin roles on it fails with
 * `CannotGrantRoles`: only `register` gives a name's admin roles, to its owner.
 *
 * @internal
 */
export const readSource = Effect.fnUntraced(function*(
  reader: Reader,
  v2: Deployments.V2,
  old: Address,
  parts: Parts
): Effect.fn.Return<Source, EnsforgeError.EnsforgeError> {
  const ref = { chainId: reader.chainId, address: old }
  const { labels, permissions } = yield* Effect.all({
    labels: collect<IndexerModel.RegistryLabel>((cursor) =>
      callIndexer(reader.ens, "getRegistryLabels", { ...ref, limit: 200, cursor }, reader.context)
    ),
    permissions: collect<IndexerModel.PermissionRow>((cursor) =>
      callIndexer(reader.ens, "getPermissions", { registry: ref, limit: 200, cursor }, reader.context)
    )
  }, { concurrency: "unbounded" })
  // A registry's rows may name only its root's holders (bigname): a subname's own come with its name, a few at a time.
  const listing = yield* Semaphore.make(10)
  const contract = { address: old, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

  const rootGrants = yield* holdersOf(reader, old, BigInt(0), addressesOf(permissions), null)
  const subnames = Arr.filter(
    yield* Effect.forEach(labels, (row) =>
      Effect.gen(function*() {
        const labelId = row.labelhash === null
          ? hexToBigInt(partsOf(row.name).labelhash)
          : hexToBigInt(row.labelhash)
        const state = yield* readContract(reader, { ...contract, functionName: "getState", args: [labelId] })
        if (state.status !== registryStatus.registered && state.status !== registryStatus.reserved) return null

        const shown = partsOf(row.name)
        const label = !shown.encodedLabel ? shown.label : yield* readContractOrUndefined(reader, {
          address: v2.contracts.labelStore,
          abi: Abis.v2.labelStore,
          functionName: "getLabel",
          args: [labelId]
        })
        if (label === undefined || label === "") {
          return yield* new InputError.InputError({
            reason: new InputError.InvalidArgument({
              argument: "name",
              input: row.name,
              detail: "the subname's label is unknown, so the new registry cannot register it"
            }),
            ...reader.context,
            contract: old
          })
        }

        const registered = state.status === registryStatus.registered
        const { resolver, subregistry, grants } = yield* Effect.all({
          resolver: readContract(reader, { ...contract, functionName: "getResolver", args: [label] }),
          subregistry: readContract(reader, { ...contract, functionName: "getSubregistry", args: [label] }),
          grants: registered
            ? Effect.flatMap(
              listing.withPermit(collect<IndexerModel.PermissionRow>((cursor) =>
                callIndexer(reader.ens, "getPermissions", { name: row.name, limit: 200, cursor }, reader.context)
              )),
              (rows) =>
                holdersOf(reader, old, labelId, addressesOf([...permissions, ...rows]), state.latestOwner)
            )
            : Effect.succeed<ReadonlyArray<Grant>>([])
        }, { concurrency: "unbounded" })

        return {
          label,
          labelId,
          status: registered ? "registered" : "reserved",
          owner: registered ? state.latestOwner : zeroAddress,
          expiry: state.expiry,
          resolver,
          subregistry,
          grants
        } satisfies Subname
      }), { concurrency: "unbounded" }),
    (subname): subname is Subname => subname !== null
  )

  for (const subname of subnames) {
    const ungrantable = subname.grants.find((grant) =>
      !isAddressEqual(grant.account, subname.owner) && (grant.roleBitmap & adminBits) !== BigInt(0)
    )
    if (ungrantable !== undefined) {
      return yield* new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.CannotGrantRoles({
          roles: ungrantable.roleBitmap & adminBits,
          roleNames: namesOf(ungrantable.roleBitmap & adminBits, "registry"),
          detail: `${ungrantable.account} holds admin roles on ${subname.label}.${parts.name}, which a new registry `
            + "gives only to a subname's owner"
        }),
        ...reader.context,
        account: ungrantable.account,
        contract: old
      })
    }
  }

  return { rootGrants, subnames }
})
