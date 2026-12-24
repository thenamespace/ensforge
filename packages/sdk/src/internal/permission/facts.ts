import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero, sameAddress } from "../address.ts"
import { isWrapperOutOfSync } from "../migration/blockers.ts"
import type { Loaded } from "../name/load.ts"
import type { RegistryState } from "../name/state.ts"
import { rootOnlyRenewal } from "../registry/renewal.ts"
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
    /** A PublicResolver the deployment names, which always lets the owner write, approvals or not. */
    readonly publicResolver: boolean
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
  /**
   * The name was renewed without the NameWrapper, which counts it as expired from its own expiry minus the grace
   * period, and lets nobody change it until `Wrapper.sync`.
   */
  readonly wrapperOutOfSync: boolean
  readonly nameWrapper: Address | null
  readonly baseRegistrar: Address | null
  /**
   * The name's controller (ENSv1 registry manager or NameWrapper owner; ENSv2 token holder, read only for `transfer`)
   * approved the account for all its names.
   */
  readonly operator: boolean
  /**
   * ENSv1 `.eth` second-level name: the registrant approved the account on the BaseRegistrar for all its names. Read
   * only for `transfer`, `reclaim` and `approve`.
   */
  readonly registrarOperator: boolean
  /** ENSv1 `.eth` second-level name: the account is the BaseRegistrar token's approved address. */
  readonly registrarApproved: boolean
  /** ENSv2: the holder's roles on the name's token, where the registry checks `canTransferAdmin`. Read for `transfer`. */
  readonly holderRoles: bigint
  /** ENSv2: the account's roles on the name's token and at its registry's root. */
  readonly roles: bigint
  /** ENSv2: the account's roles at the root of the name's registry only, which root-only roles such as `renew` need. */
  readonly rootRoles: bigint
  /**
   * ENSv2: the name's registry checks `renew` at its root only (contracts-v2 #505). Read only for `renew`; registries on
   * an earlier implementation also accept it on the name (KL-23).
   */
  readonly rootOnlyRenewal: boolean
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

/**
 * The owner a node-authorized resolver checks: PublicResolverV2 the name's owner in ENSv2's registries, so no one for
 * a name still on ENSv1; ENSv1 resolvers the registry owner, or the NameWrapper's owner of a wrapped name.
 *
 * @internal
 */
export const resolverOwner = (reader: Reader, loaded: Loaded, description: Description): Address | null => {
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

  return {
    _tag: "Owner",
    address,
    owner,
    ...approvals,
    publicResolver: description.kind === "public-resolver" || description.kind === "public-resolver-v2"
  }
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
  if (state.protocol !== "v2" || state.registry === null) {
    return Effect.succeed({ roles: BigInt(0), rootRoles: BigInt(0) })
  }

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
    ([root, token]) => ({ roles: root | token, rootRoles: root })
  )
}

// What moving the name's token needs: the registrant's BaseRegistrar approvals (ENSv1), or the holder's ERC-1155
// approval and token roles (ENSv2).
const readHolderFacts = (
  reader: Reader,
  state: RegistryState,
  account: Address,
  operations: ReadonlyArray<Operation>
) => {
  const none = Effect.succeed({
    registrarOperator: false,
    registrarApproved: false,
    v2Operator: false,
    holderRoles: BigInt(0)
  })
  const moves = Arr.some(
    operations,
    (operation) => operation === "transfer" || operation === "reclaim" || operation === "approve"
  )
  if (!moves) return none

  const baseRegistrar = reader.ens.deployment.v1?.contracts.baseRegistrar
  if (state.protocol === "v1" && state.registrant !== null && state.tokenId !== null && baseRegistrar !== undefined) {
    const registrar = { address: baseRegistrar, abi: Abis.v1.baseRegistrar, contractKind: "registrar" } as const

    return Effect.map(
      Effect.all([
        readContract(reader, { ...registrar, functionName: "isApprovedForAll", args: [state.registrant, account] }),
        readContract(reader, { ...registrar, functionName: "getApproved", args: [state.tokenId] })
      ], { concurrency: "unbounded" }),
      ([all, approved]) => ({
        registrarOperator: all,
        registrarApproved: sameAddress(approved, account),
        v2Operator: false,
        holderRoles: BigInt(0)
      })
    )
  }

  if (state.protocol !== "v2" || state.registry === null || state.owner === null || state.resource === null) return none
  const registry = { address: state.registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

  return Effect.map(
    Effect.all([
      readContract(reader, { ...registry, functionName: "isApprovedForAll", args: [state.owner, account] }),
      readContract(reader, { ...registry, functionName: "roles", args: [state.resource, state.owner] })
    ], { concurrency: "unbounded" }),
    ([v2Operator, holderRoles]) => ({ registrarOperator: false, registrarApproved: false, v2Operator, holderRoles })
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
    roles: onName ? readRoles(reader, state, account) : Effect.succeed({ roles: BigInt(0), rootRoles: BigInt(0) }),
    holder: readHolderFacts(reader, state, account, operations),
    rootOnlyRenewal: state.protocol === "v2" && state.registry !== null && Arr.contains(operations, "renew")
      ? rootOnlyRenewal(reader, state.registry)
      : Effect.succeed(true),
    resolver: !onRecords || resolverAddress === null
      ? Effect.succeed(null)
      : readResolverFacts(reader, loaded, account, operations, resolverAddress, resolver?.description)
  }, { concurrency: "unbounded" })

  const { holder: { v2Operator, ...holder }, operator, roles, ...rest } = facts

  return {
    account,
    state,
    fuses: state.wrapped ? data.v1?.wrapper.fuses ?? 0 : 0,
    wrapperOutOfSync: state.wrapped && nameWrapper !== null && isWrapperOutOfSync(data, nameWrapper),
    nameWrapper,
    baseRegistrar: reader.ens.deployment.v1?.contracts.baseRegistrar ?? null,
    operator: operator || v2Operator,
    ...holder,
    ...rest,
    ...roles
  }
})
