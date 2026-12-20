import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero, sameAddress } from "../address.ts"
import type { Loaded } from "../name/load.ts"
import type { RegistryState } from "../name/state.ts"
import { describe, type Description } from "../resolver/describe.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Operation } from "./evaluate.ts"
import { recordResource } from "./records.ts"

/**
 * What the engine knows about the resolver records are written to, for one account.
 *
 * - `Roles`: a PermissionedResolver; the account's roles at its root and on each record resource checked.
 * - `Owner`: a resolver that authorizes by node, such as a PublicResolver. `operator` and `delegate` are `undefined`
 *   when the resolver does not answer the PublicResolver approval reads.
 * - `Closed`: a resolver nothing can write to, such as a bridge or a frozen PublicResolver.
 *
 * @internal
 */
export type ResolverFacts =
  | {
    readonly _tag: "Roles"
    readonly address: Address
    readonly rootRoles: bigint
    readonly resourceRoles: ReadonlyMap<bigint, bigint>
  }
  | {
    readonly _tag: "Owner"
    readonly address: Address
    readonly owner: Address | null
    readonly operator: boolean | undefined
    readonly delegate: boolean | undefined
  }
  | { readonly _tag: "Closed"; readonly address: Address }

/**
 * What the engine knows about one account and one name: everything `evaluate` reads, so it stays pure.
 *
 * @internal
 */
export interface Facts {
  readonly account: Address
  readonly state: RegistryState
  /** The NameWrapper fuses burned on the name; `0` when it is not wrapped. */
  readonly fuses: number
  readonly nameWrapper: Address | null
  /** ENSv1: the name's controller (registry manager, or NameWrapper owner) approved the account for all its names. */
  readonly operator: boolean
  /** ENSv2: the account's roles on the name's token and at its registry's root. */
  readonly roles: bigint
  /** The resolver records are checked on; `null` when there is none, or no record operation. */
  readonly resolver: ResolverFacts | null
}

/**
 * The resolver records are checked on, when it is not the name's own: the one a write switches the name to. Pass its
 * description when the write already has it.
 *
 * @internal
 */
export interface ResolverTarget {
  readonly address: Address | null
  readonly description?: Description | undefined
}

// The owner a node-authorized resolver checks: PublicResolverV2 the name's owner in ENSv2's registries, so no one for
// a name still on ENSv1; ENSv1 resolvers the registry owner, or the NameWrapper's owner of a wrapped name.
const resolverOwner = (reader: Reader, loaded: Loaded, description: Description): Address | null => {
  if (description.kind === "public-resolver-v2") return loaded.state.protocol === "v2" ? loaded.state.owner : null

  const v1 = loaded.data.v1
  const registryOwner = nonZero(v1?.registryOwner)
  const nameWrapper = reader.ens.deployment.v1?.contracts.nameWrapper

  return nameWrapper !== undefined && sameAddress(registryOwner, nameWrapper)
    ? nonZero(v1?.wrapper.owner)
    : registryOwner
}

const readResolverFacts = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  account: Address,
  operations: ReadonlyArray<Operation>,
  address: Address,
  known: Description | undefined
): Effect.fn.Return<ResolverFacts, EnsforgeError.EnsforgeError> {
  const description = known ?? (yield* describe(reader, address, loaded.data.parts.node))

  if (description.authorization === "none") return { _tag: "Closed", address }
  if (description.authorization === "roles") {
    const records = Arr.filter(operations, (operation) => typeof operation !== "string")
    const resources = Arr.dedupe(Arr.filter(Arr.map(records, recordResource), (resource) => resource !== BigInt(0)))
    const resolver = {
      address,
      abi: Abis.v2.permissionedResolver,
      functionName: "roles",
      contractKind: "resolver"
    } as const
    const { rootRoles, resourceRoles } = yield* Effect.all({
      rootRoles: readContract(reader, { ...resolver, args: [BigInt(0), account] }),
      resourceRoles: Effect.forEach(
        resources,
        (resource) =>
          Effect.map(
            readContract(reader, { ...resolver, args: [resource, account] }),
            (roles) => [resource, roles] as const
          ),
        { concurrency: "unbounded" }
      )
    }, { concurrency: "unbounded" })

    return { _tag: "Roles", address, rootRoles, resourceRoles: new Map(resourceRoles) }
  }

  // Custom resolvers may still follow the PublicResolver's approvals; one that does not answers neither read.
  const owner = resolverOwner(reader, loaded, description)
  const publicResolver = { address, abi: Abis.v1.publicResolver, contractKind: "resolver" } as const
  const approvals = owner === null
    ? { operator: false, delegate: false }
    : yield* Effect.all({
      operator: readContractOrUndefined(reader, {
        ...publicResolver,
        functionName: "isApprovedForAll",
        args: [owner, account]
      }),
      delegate: readContractOrUndefined(reader, {
        ...publicResolver,
        functionName: "isApprovedFor",
        args: [owner, loaded.data.parts.node, account]
      })
    }, { concurrency: "unbounded" })

  return { _tag: "Owner", address, owner, ...approvals }
})

// ENSv1: whether the name's controller approved the account for all its names, on the contract that holds it.
const readOperator = (reader: Reader, state: RegistryState, account: Address, nameWrapper: Address | null) => {
  if (state.protocol !== "v1" || state.registry === null) return Effect.succeed(false)
  if (!state.wrapped) {
    return state.manager === null ? Effect.succeed(false) : readContract(reader, {
      address: state.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "isApprovedForAll",
      args: [state.manager, account],
      contractKind: "registry"
    })
  }

  return state.owner === null || nameWrapper === null ? Effect.succeed(false) : readContract(reader, {
    address: nameWrapper,
    abi: Abis.v1.nameWrapper,
    functionName: "isApprovedForAll",
    args: [state.owner, account],
    contractKind: "wrapper"
  })
}

// ENSv2: the account's roles on the name's token and at its registry's root, which every name role also accepts.
const readRoles = (reader: Reader, state: RegistryState, account: Address) => {
  if (state.protocol !== "v2" || state.registry === null) return Effect.succeed(BigInt(0))

  const registry = {
    address: state.registry,
    abi: Abis.v2.permissionedRegistry,
    functionName: "roles",
    contractKind: "registry"
  } as const

  return Effect.map(
    Effect.all([
      readContract(reader, { ...registry, args: [BigInt(0), account] }),
      state.resource === null
        ? Effect.succeed(BigInt(0))
        : readContract(reader, { ...registry, args: [state.resource, account] })
    ], { concurrency: "unbounded" }),
    ([root, token]) => root | token
  )
}

/**
 * Reads the facts for `account` and a loaded name in one batched round: the ENSv1 operator approval or the ENSv2
 * roles when a name operation is checked, and the resolver's roles or approvals when a record operation is. Records
 * are checked on `resolver` when given, else on the name's own resolver; a resolver not yet described is described
 * first.
 *
 * @internal
 */
export const readFacts = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  account: Address,
  operations: ReadonlyArray<Operation>,
  resolver?: ResolverTarget | undefined
): Effect.fn.Return<Facts, EnsforgeError.EnsforgeError> {
  const { state, data } = loaded
  const nameWrapper = reader.ens.deployment.v1?.contracts.nameWrapper ?? null
  const onName = Arr.some(operations, (operation) => typeof operation === "string")
  const onRecords = Arr.some(operations, (operation) => typeof operation !== "string")
  const resolverAddress = resolver === undefined ? state.resolver : resolver.address

  const facts = yield* Effect.all({
    operator: onName ? readOperator(reader, state, account, nameWrapper) : Effect.succeed(false),
    roles: onName ? readRoles(reader, state, account) : Effect.succeed(BigInt(0)),
    resolver: !onRecords || resolverAddress === null
      ? Effect.succeed(null)
      : readResolverFacts(reader, loaded, account, operations, resolverAddress, resolver?.description)
  }, { concurrency: "unbounded" })

  return { account, state, fuses: state.wrapped ? data.v1?.wrapper.fuses ?? 0 : 0, nameWrapper, ...facts }
})
