import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, getAddress, hexToBigInt, isAddress, isAddressEqual, zeroAddress } from "viem"
import { getCode } from "viem/actions"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import * as ResolverError from "../../ResolverError.ts"
import type * as Wrapper from "../../Wrapper.ts"
import { nonZero } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { l2LocationOf } from "../name/location.ts"
import type { Parts } from "../name/parts.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContract } from "../rpc/readContract.ts"
import { blockOf, on, type Reader } from "../rpc/reader.ts"
import { table as fuseBits } from "../wrapper/fuses.ts"
import type { PlanContext } from "../write/write.ts"
import type { L2Location, L2State } from "./l2State.ts"

// Basenames and Linea Names fork ENSv1, so their names take ENS's registry and NameWrapper calls on their L2. The
// other families have registries of their own: ensforge moves and approves their ERC-721 tokens, and writes records
// to their resolvers, but leaves the rest to each namespace's app.

/**
 * A registered name in an L2 namespace, read on its L2 (`reader` is on that chain).
 *
 * @internal
 */
export interface L2Target {
  readonly reader: Reader
  readonly location: L2Location
  readonly state: L2State
}

/**
 * The ENSv1-fork contracts of a Basenames or Linea name, and the contract its own calls go to: the NameWrapper for a
 * wrapped Linea name, else the registry.
 *
 * @internal
 */
export interface Fork {
  readonly registry: Address
  /** Linea Names' NameWrapper; Basenames has none. */
  readonly nameWrapper: Address | undefined
  /** The family's current resolver: `"default"` names it, and new subnames get it. */
  readonly resolver: Address
  readonly to: Address
}

/**
 * Where a write on a name in an L2 namespace goes: the name, read on its L2, or `null` for a name in no L2
 * namespace. Fails when the client cannot reach the L2 (`ChainNotConfigured`) or the name is not registered there.
 *
 * @internal
 */
export const l2Target = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts
): Effect.fn.Return<L2Target | null, EnsforgeError.EnsforgeError> {
  const location = yield* l2LocationOf(reader, parts)
  if (location === null) return null

  const l2 = yield* Effect.fromResult(on(reader, location.chainId))
  const { readL2State } = yield* Effect.promise(() => import("./l2State.ts"))
  const state = yield* readL2State(l2, location, parts)
  if (state.status !== "registered") {
    return yield* new NameError.NameError({
      reason: state.status === "grace" || state.status === "expired"
        ? new NameError.NameExpired(state.expiry === null ? {} : { expiry: state.expiry })
        : new NameError.NameNotRegistered({ detail: `on chain ${location.chainId}` }),
      ...l2.context
    })
  }

  return { reader: l2, location, state }
})

/**
 * The fork contracts of a Basenames or Linea name, or `null` for a name of another family, whose registry is its own.
 *
 * @internal
 */
export const forkContractsOf = ({ location, reader, state }: L2Target): Fork | null => {
  const namespaces = reader.ens.deployment.namespaces ?? {}
  const contracts = location.id === "basenames"
    ? namespaces.basenames?.contracts
    : location.id === "linea"
    ? namespaces.linea?.contracts
    : undefined
  if (contracts === undefined) return null

  const nameWrapper = "nameWrapper" in contracts ? contracts.nameWrapper : undefined

  return {
    registry: contracts.registry,
    nameWrapper,
    resolver: contracts.resolver,
    to: state.wrapped && nameWrapper !== undefined ? nameWrapper : contracts.registry
  }
}

/**
 * The fork contracts of a Basenames or Linea name. A name of another family is `NameExternal`: its namespace's own
 * app changes it.
 *
 * @internal
 */
export const forkOf = (target: L2Target, operation: string): Effect.Effect<Fork, NameError.NameError> => {
  const fork = forkContractsOf(target)
  if (fork !== null) return Effect.succeed(fork)

  return Effect.fail(
    new NameError.NameError({
      reason: new NameError.NameExternal({
        chainId: target.location.chainId,
        detail: `ensforge writes ${operation} only on Basenames and Linea Names; ${target.location.id} names are not`
      }),
      ...target.reader.context
    })
  )
}

/**
 * Fails unless `account` controls the fork name `parts`, as its registry or NameWrapper checks it: the owner, or an
 * operator the owner approved for all. With `fuse`, a wrapped name that burned it is `FuseBurned`. Returns the
 * name's fuses (`0` when unwrapped).
 *
 * @internal
 */
export const requireControl = Effect.fnUntraced(function*(
  reader: Reader,
  fork: Fork,
  parts: Parts,
  account: Address,
  fuse?: Wrapper.Fuse | undefined
): Effect.fn.Return<number, EnsforgeError.EnsforgeError> {
  const manager = nonZero(
    yield* readContract(reader, {
      address: fork.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "owner",
      args: [parts.node],
      contractKind: "registry"
    })
  )
  const wrapped = manager !== null && fork.nameWrapper !== undefined && isAddressEqual(manager, fork.nameWrapper)
  const [owner, fuses] = wrapped && fork.nameWrapper !== undefined
    ? yield* readContract(reader, {
      address: fork.nameWrapper,
      abi: Abis.v1.nameWrapper,
      functionName: "getData",
      args: [hexToBigInt(parts.node)],
      contractKind: "wrapper"
    }).pipe(Effect.map(([holder, burned]) => [nonZero(holder), burned] as const))
    : [manager, 0] as const
  const fail = (reason: AuthorizationError.Reason) =>
    new AuthorizationError.AuthorizationError({ reason, ...reader.context, account })

  if (fuse !== undefined && (fuses & fuseBits[fuse]) !== 0) {
    return yield* fail(new AuthorizationError.FuseBurned({ detail: `${parts.name} burned \`${fuse}\`` }))
  }
  if (owner === null) return yield* fail(new AuthorizationError.NotOwner({}))
  if (isAddressEqual(owner, account)) return fuses

  // `isApprovedForAll(owner, operator)` has one selector on the registry and the NameWrapper.
  const operator = yield* readContract(reader, {
    address: wrapped && fork.nameWrapper !== undefined ? fork.nameWrapper : fork.registry,
    abi: Abis.v1.ensRegistry,
    functionName: "isApprovedForAll",
    args: [owner, account],
    contractKind: wrapped ? "wrapper" : "registry"
  })
  if (operator) return fuses

  return yield* fail(new AuthorizationError.NotOwner({ owner }))
})

/**
 * The resolver a fork name may point at: `"default"` is the family's current resolver, `null` none. The address must
 * have code on the L2 unless `allowNonContract`. Linea Names' Ethereum resolver proves records from Linea's
 * PublicResolver alone, so a Linea name takes no other: it would stop resolving.
 *
 * @internal
 */
export const forkResolver = Effect.fnUntraced(function*(
  target: L2Target,
  fork: Fork,
  resolver: string | null,
  options: { readonly allowNonContract?: boolean | undefined } = {}
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const { reader } = target
  if (resolver === null) return zeroAddress
  if (resolver === "default") return fork.resolver
  if (!isAddress(resolver)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({ input: resolver, detail: "the resolver is not an address" }),
      ...reader.context
    })
  }

  const address = getAddress(resolver)
  if (target.location.id === "linea" && !isAddressEqual(address, fork.resolver)) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({
        feature: "Other resolvers on Linea Names",
        detail: "Linea names resolve from Ethereum only through Linea's PublicResolver; use `resolver: \"default\"`"
      }),
      ...reader.context,
      contract: fork.resolver
    })
  }
  if (options.allowNonContract === true || isAddressEqual(address, fork.resolver)) return address

  const code = yield* Effect.tryPromise({
    try: () => getCode(reader.client, { address, ...blockOf(reader) }),
    catch: (cause) => fromViem(cause, { ...reader.context, contract: address, functionName: "eth_getCode" })
  })
  if (code !== undefined && code !== "0x") return address

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.ResolverNotDeployed({ resolver: address }),
    ...reader.context
  })
})

/**
 * A plan of `steps` on the target's L2, for the write the reader's context names.
 *
 * @internal
 */
export const l2Plan = (
  target: L2Target,
  context: PlanContext,
  parts: Parts,
  steps: ReadonlyArray<Plan.Step>
): Plan.Plan =>
  makePlan({
    operation: target.reader.context.operation ?? "",
    chainId: target.reader.chainId,
    account: context.account,
    steps,
    touches: { names: [parts.name], addresses: [] }
  })

/**
 * Plans pointing a Basenames or Linea name at a resolver on its L2, or `null` for a name in no L2 namespace.
 *
 * @internal
 */
export const setResolverPlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  options: { readonly resolver: string | null; readonly allowNonContract?: boolean | undefined }
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const target = yield* l2Target(reader, parts)
  if (target === null) return null

  const fork = yield* forkOf(target, "resolvers")
  const resolver = yield* forkResolver(target, fork, options.resolver, options)
  if (context.account !== undefined) {
    yield* requireControl(target.reader, fork, parts, context.account, "cannotSetResolver")
  }

  return l2Plan(target, context, parts, [{
    id: "resolver",
    description: options.resolver === null ? "Remove resolver" : "Set resolver",
    calls: [V1Calls.setResolver(fork.to, parts.node, resolver)]
  }])
})

/**
 * Plans setting a Basenames or Linea name's TTL on its L2, or `null` for a name in no L2 namespace.
 *
 * @internal
 */
export const setTtlPlan = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader,
  parts: Parts,
  ttl: bigint
): Effect.fn.Return<Plan.Plan | null, EnsforgeError.EnsforgeError> {
  const target = yield* l2Target(reader, parts)
  if (target === null) return null

  const fork = yield* forkOf(target, "TTLs")
  if (context.account !== undefined) {
    yield* requireControl(target.reader, fork, parts, context.account, "cannotSetTtl")
  }

  return l2Plan(target, context, parts, [{
    id: "ttl",
    description: "Set TTL",
    calls: [V1Calls.setTtl(fork.to, parts.node, ttl)]
  }])
})
