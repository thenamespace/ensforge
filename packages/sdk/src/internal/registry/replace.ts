import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, hexToBigInt, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registry from "../../Registry.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import type { Grant } from "../grants.ts"
import { callIndexer } from "../indexer/call.ts"
import { load } from "../name/load.ts"
import { parts as toParts, partsOf } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { subregistryUnchanged } from "../plan/precondition.ts"
import { randomSalt } from "../resolver/deploy.ts"
import { hasCode } from "../reverse/calls.ts"
import { namesOf } from "../role/table.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import * as V2Calls from "../subname/v2Calls.ts"
import { make as makeWrite } from "../write/write.ts"
import { attachCalls, deployUserRegistry, parentLabel, rootRoles } from "./deploy.ts"
import { inspect } from "./inspect.ts"
import { requireAttachable } from "./plans.ts"

const operation = "Registry.replace"

const registryStatus = { reserved: 1, registered: 2 } as const
// Admin roles sit 128 bits above their roles. On a name, an account may grant only the roles whose admin it holds, never
// an admin role: only `register` gives one, to the owner.
const adminBits = Roles.enhancedAccessControl.allRoles & ~((BigInt(1) << BigInt(128)) - BigInt(1))

// One subname of the registry as the copy registers it again.
interface Subname {
  readonly label: string
  readonly labelId: bigint
  readonly status: "registered" | "reserved"
  readonly owner: Address
  readonly expiry: bigint
  readonly resolver: Address
  readonly subregistry: Address
  readonly grants: ReadonlyArray<Grant>
}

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
 * Who holds roles on `resource` (`0n` for the root, else a label's ID), as `grants`, from the indexer's candidates read
 * on chain. The holders must add up to the registry's assignee counts, else the indexer missed one: `IndexerBehind`.
 * An approved operator reads with its owner's roles merged in: only its own are its grant.
 */
const holdersOf = Effect.fnUntraced(function*(
  reader: Reader,
  registry: Address,
  resource: bigint,
  candidates: ReadonlyArray<Address>,
  owner: Address | null
): Effect.fn.Return<ReadonlyArray<Grant>, EnsforgeError.EnsforgeError> {
  const contract = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

  const { counts, held } = yield* Effect.all({
    counts: Effect.map(
      readContract(reader, {
        ...contract,
        functionName: "getAssigneeCount",
        args: [resource, Roles.enhancedAccessControl.allRoles]
      }),
      ([counts]) => counts
    ),
    held: Effect.forEach(candidates, (account) =>
      Effect.all({
        roles: readContract(reader, { ...contract, functionName: "roles", args: [resource, account] }),
        operator: owner === null || isAddressEqual(owner, account)
          ? Effect.succeed(false)
          : readContract(reader, { ...contract, functionName: "isApprovedForAll", args: [owner, account] })
      }), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })
  const ownerRoles = owner === null
    ? BigInt(0)
    : held[candidates.findIndex((account) => isAddressEqual(account, owner))]?.roles ?? BigInt(0)

  const grants = Arr.filter(
    Arr.map(candidates, (account, index) => {
      const { operator, roles } = held[index] ?? { operator: false, roles: BigInt(0) }

      return { account, roleBitmap: operator ? roles & ~ownerRoles : roles }
    }),
    (grant) => grant.roleBitmap !== BigInt(0)
  )
  // Each role keeps a 4-bit holder count in its own nybble, so the holders' bitmaps add up to the counts.
  const verified = Arr.reduce(grants, BigInt(0), (total, grant) => total + grant.roleBitmap)
  if (verified === counts) return grants

  return yield* new IndexerError.IndexerError({
    reason: new IndexerError.IndexerBehind({
      indexer: reader.ens.config.indexer?.id,
      detail: `it does not list every account holding roles in ${registry}`
    }),
    ...reader.context,
    contract: registry
  })
})

/** @internal */
export const replace = (
  options: Registry.replace.Options
): Write.Write<Registry.replace.Value, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

      const v2 = reader.ens.deployment.v2
      if (v2 === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 registries" }),
          ...reader.context
        })
      }
      // CREATE2 addresses depend on the account that deploys, so it must be known before sending.
      const signer = context.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the new registry's address depends on the account" }),
          ...reader.context
        })
      }
      const sender = (yield* context.sender) ?? signer

      const loaded = yield* load(reader, parts)
      const holder = yield* requireAttachable(reader, loaded, sender)
      const old = loaded.state.subregistry
      if (old === null) {
        return yield* new NameError.NameError({
          reason: new NameError.RegistryNotFound({
            detail: "the name has no subregistry to replace; `Registry.deploy({ attachTo })` creates one"
          }),
          ...reader.context
        })
      }
      const info = yield* inspect(reader, old, undefined)
      if (info.kind !== "user") {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "name",
            input: parts.name,
            detail: `its subregistry ${old} is a ${info.kind} registry; only user registries can be replaced`
          }),
          ...reader.context,
          contract: old
        })
      }
      const { label: homeLabel, warnings: labelWarnings } = yield* parentLabel(reader, parts)

      // The indexer nominates the subnames and role holders; every value the copy writes is read on chain.
      const ref = { chainId: reader.chainId, address: old }
      const { labels, permissions } = yield* Effect.all({
        labels: collect<IndexerModel.RegistryLabel>((cursor) =>
          callIndexer(reader.ens, "getRegistryLabels", { ...ref, limit: 200, cursor }, reader.context)
        ),
        permissions: collect<IndexerModel.PermissionRow>((cursor) =>
          callIndexer(reader.ens, "getPermissions", { registry: ref, limit: 200, cursor }, reader.context)
        )
      }, { concurrency: "unbounded" })
      const candidates = Arr.dedupeWith(Arr.map(permissions, (row) => row.address), (a: Address, b: Address) =>
        isAddressEqual(a, b))
      const contract = { address: old, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

      const rootGrants = yield* holdersOf(reader, old, BigInt(0), candidates, null)
      const subnames = Arr.filter(
        yield* Effect.forEach(labels, (row) =>
          Effect.gen(function*() {
            const labelId = row.labelhash === null
              ? hexToBigInt(partsOf(row.name).labelhash)
              : hexToBigInt(row.labelhash)
            const state = yield* readContract(reader, { ...contract, functionName: "getState", args: [labelId] })
            if (state.status !== registryStatus.registered && state.status !== registryStatus.reserved) {
              return null
            }

            // A label known only by its hash is registered again by its text, which the LabelStore may hold.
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
                ? holdersOf(reader, old, labelId, candidates, state.latestOwner)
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
        (subname): subname is Subname =>
          subname !== null
      )

      // Only `register` gives a name's admin roles, to its owner: another account's cannot be copied.
      for (const subname of subnames) {
        const ungrantable = subname.grants.find((grant) =>
          !isAddressEqual(grant.account, subname.owner) && (grant.roleBitmap & adminBits) !== BigInt(0)
        )
        if (ungrantable !== undefined) {
          return yield* new AuthorizationError.AuthorizationError({
            reason: new AuthorizationError.CannotGrantRoles({
              roles: ungrantable.roleBitmap & adminBits,
              roleNames: namesOf(ungrantable.roleBitmap & adminBits, "registry"),
              detail:
                `${ungrantable.account} holds admin roles on ${subname.label}.${parts.name}, which a new registry `
                + "gives only to a subname's owner"
            }),
            ...reader.context,
            account: ungrantable.account,
            contract: old
          })
        }
      }

      // The sender registers the subnames and grants their roles with every root role, given back once the copy is
      // done, unless the old registry gave it them too.
      const kept = Arr.reduce(
        Arr.filter(rootGrants, (grant) => isAddressEqual(grant.account, sender)),
        BigInt(0),
        (roles, grant) => roles | grant.roleBitmap
      )
      const temporary = rootRoles(false) & ~kept
      const deployment = deployUserRegistry(v2, {
        deployer: sender,
        owners: [],
        emancipated: false,
        salt: options.salt ?? randomSalt(),
        grants: [
          ...Arr.filter(rootGrants, (grant) => !isAddressEqual(grant.account, sender)),
          { account: sender, roleBitmap: kept | temporary }
        ]
      })
      const replacement = deployment.address
      // CREATE2 cannot deploy twice at one address. A random salt never collides; a chosen one may.
      if (options.salt !== undefined && (yield* hasCode(reader, replacement))) {
        return yield* new InputError.InputError({
          reason: new InputError.SaltTaken({ address: replacement }),
          ...reader.context,
          contract: replacement
        })
      }
      const call = (to: Address, data: Plan.Call["data"]): Plan.Call => ({ to, data, value: BigInt(0) })

      const copy: Array<Plan.Call> = []
      if (homeLabel !== undefined) {
        copy.push(call(
          replacement,
          encodeFunctionData({
            abi: Abis.v2.userRegistry,
            functionName: "setParent",
            args: [holder.parentRegistry, homeLabel]
          })
        ))
      }
      for (const subname of subnames) {
        const ownerRoles = Arr.reduce(
          Arr.filter(subname.grants, (grant) => isAddressEqual(grant.account, subname.owner)),
          BigInt(0),
          (roles, grant) => roles | grant.roleBitmap
        )
        copy.push(V2Calls.register(replacement, {
          label: subname.label,
          owner: subname.owner,
          subregistry: subname.subregistry,
          resolver: subname.resolver,
          roleBitmap: ownerRoles,
          expiry: subname.expiry
        }))
        for (const grant of subname.grants) {
          if (isAddressEqual(grant.account, subname.owner)) continue

          copy.push(call(
            replacement,
            encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "grantRoles",
              args: [subname.labelId, grant.roleBitmap, grant.account]
            })
          ))
        }
      }

      // A subname's own registry records its parent for its canonical name: moved when the sender may, else it
      // keeps naming the old registry, which still resolves nothing for it.
      const children = yield* Effect.forEach(
        Arr.filter(subnames, (subname) => !isAddressEqual(subname.subregistry, zeroAddress)),
        (subname) =>
          Effect.all({
            subname: Effect.succeed(subname),
            parent: readContractOrUndefined(reader, {
              address: subname.subregistry,
              abi: Abis.v2.userRegistry,
              functionName: "getParent"
            }).pipe(Effect.orElseSucceed(() => undefined)),
            movable: readContractOrUndefined(reader, {
              address: subname.subregistry,
              abi: Abis.v2.userRegistry,
              functionName: "hasRootRoles",
              args: [Roles.registry.setParent, sender]
            }).pipe(Effect.orElseSucceed(() => undefined))
          }),
        { concurrency: "unbounded" }
      )
      const onOld = Arr.filter(
        children,
        ({ parent, subname }) => parent !== undefined && isAddressEqual(parent[0], old) && parent[1] === subname.label
      )
      const moves = Arr.map(
        Arr.filter(onOld, ({ movable }) => movable === true),
        ({ subname }) =>
          call(
            subname.subregistry,
            encodeFunctionData({
              abi: Abis.v2.userRegistry,
              functionName: "setParent",
              args: [replacement, subname.label]
            })
          )
      )
      const unmoved = Arr.filter(onOld, ({ movable }) => movable !== true)

      const warnings: Array<Plan.Warning> = [...labelWarnings]
      if (unmoved.length > 0) {
        warnings.push({
          code: "SUBREGISTRY_PARENT_UNCHANGED",
          message: `The registries of ${
            Arr.join(Arr.map(unmoved, ({ subname }) => `${subname.label}.${parts.name}`), ", ")
          } still name the old registry as their parent; their holders fix it with \`Registry.attach\`.`
        })
      }

      const switchCalls = [
        ...moves,
        ...(temporary === BigInt(0) ? [] : [
          call(
            replacement,
            encodeFunctionData({
              abi: Abis.v2.userRegistry,
              functionName: "revokeRootRoles",
              args: [temporary, sender]
            })
          )
        ]),
        // The name switches last: until then it resolves its subnames through the old registry.
        ...attachCalls({ ...holder, registry: replacement, label: undefined })
      ]
      const known = homeLabel ?? (parts.encodedLabel ? undefined : parts.label)

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps: [
          { id: "deploy", description: "Deploy registry", calls: [deployment.call] },
          ...(copy.length === 0 ? [] : [{ id: "copy", description: "Copy subnames", calls: copy }]),
          {
            id: "switch",
            description: "Switch subregistry",
            calls: switchCalls,
            ...(known === undefined ? {} : { preconditions: [subregistryUnchanged(holder.parentRegistry, known, old)] })
          }
        ],
        warnings,
        deploys: [{ contract: "registry", address: replacement }],
        touches: {
          names: [parts.name, ...Arr.map(subnames, (subname) => `${subname.label}.${parts.name}`)],
          addresses: []
        }
      })
    }),
    // A replacement plan deploys exactly one registry.
    value: (plan): Registry.replace.Value => ({ registry: plan.deploys[0]?.address as Address })
  })
