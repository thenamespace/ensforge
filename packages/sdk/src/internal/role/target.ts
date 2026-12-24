import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import { type Address, type Hex, hexToBigInt } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import * as ResolverError from "../../ResolverError.ts"
import type * as Role from "../../Role.ts"
import { nonZero, requireAddress } from "../address.ts"
import { load, type Loaded } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireLanded } from "../plan/earlier.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The contract and EAC resource a role scope names.
 *
 * @internal
 */
export interface Located {
  readonly contract: Address
  /** `0n` for the root. */
  readonly resource: bigint
  /** The id a registry's EAC functions take for the name: any version of its token id. `null` at the root. */
  readonly anyId: bigint | null
  /** The name's holder in the registry, for a name's registry roles; `null` when it has none. */
  readonly owner: Address | null
  /** The name, when the scope named one and ensforge loaded it. */
  readonly loaded: Loaded | undefined
}

const invalid = (reader: Reader, argument: string, detail: string) =>
  new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, detail }), ...reader.context })

// Registry and resolver roles share bit positions, so a grant on the wrong kind of contract would give other roles:
// the contract must report (ERC-165) being the kind `target` says. An address without code supports nothing.
const kindOf = Effect.fnUntraced(function*(
  reader: Reader,
  contract: Address
): Effect.fn.Return<Role.Target | undefined, EnsforgeError.EnsforgeError> {
  const supports = (interfaceId: Hex) =>
    readContractOrUndefined(reader, {
      address: contract,
      abi: Abis.shared.erc165,
      functionName: "supportsInterface",
      args: [interfaceId]
    }).pipe(
      Effect.catchIf(
        (error) => error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed",
        () => Effect.undefined
      )
    )
  const { registry, resolver } = yield* Effect.all({
    registry: supports(InterfaceIds.registry.permissionedRegistry),
    resolver: supports(InterfaceIds.resolver.permissionedResolver)
  }, { concurrency: "unbounded" })

  return registry === true && resolver !== true
    ? "registry"
    : resolver === true && registry !== true
    ? "resolver"
    : undefined
})

/**
 * Locates a role scope: a name's registry or resolver, or an explicit contract, with the resource roles are read or
 * changed on. PermissionedResolver roles per record go through `Permission.setRecordAccess`, so resolvers are
 * root-only here.
 *
 * @internal
 */
export const locate = Effect.fnUntraced(function*(
  reader: Reader,
  scope: Role.Scope
): Effect.fn.Return<Located, EnsforgeError.EnsforgeError> {
  const root = scope.root === true
  if (scope.target !== "registry" && scope.target !== "resolver") {
    return yield* invalid(reader, "target", "pass `\"registry\"` or `\"resolver\"`")
  }
  if (scope.target === "resolver" && !root) {
    return yield* invalid(
      reader,
      "root",
      "resolver roles are per record; pass `root: true`, or use `Permission.setRecordAccess`"
    )
  }
  if (scope.name === undefined && (!root || scope.contract === undefined)) {
    return yield* invalid(
      reader,
      "name",
      root ? "pass `name` or `contract`" : "pass `name` for a name's roles, or `root: true`"
    )
  }

  const explicit = scope.contract === undefined
    ? undefined
    : yield* Effect.fromResult(requireAddress(scope.contract, "contract", reader.context))
  const parts = scope.name === undefined ? undefined : yield* Effect.fromResult(toParts(scope.name, reader.context))
  const named = parts === undefined ? reader : { ...reader, context: { ...reader.context, ensName: parts.name } }
  const loaded = parts === undefined || explicit !== undefined ? undefined : yield* load(named, parts)

  if (loaded !== undefined && scope.target === "registry" && loaded.state.protocol !== "v2") {
    return yield* new NameError.NameError({
      reason: new NameError.UnsupportedProtocol({
        operation: "registry roles",
        detail: "only ENSv2 registries hold roles; an ENSv1 name has none"
      }),
      ...named.context
    })
  }

  const found = explicit ?? (scope.target === "registry" ? loaded?.state.registry : loaded?.state.resolver) ?? null
  if (found === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parts?.name }),
      ...named.context
    })
  }
  const contract = found
  const context = { ...named.context, contract }

  yield* requireLanded({ ...named, context }, contract)

  // A name's registry is one by construction; check every other contract.
  if (explicit !== undefined || scope.target === "resolver") {
    const kind = yield* kindOf(named, contract)
    if (kind !== scope.target && explicit === undefined) {
      return yield* new ResolverError.ResolverError({
        reason: new ResolverError.ResolverProfileUnsupported({
          detail: "the name's resolver is not a PermissionedResolver, the resolver that holds roles"
        }),
        ...context
      })
    }
    if (kind !== scope.target) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidAddress({
          input: contract,
          detail: `it is not ${scope.target === "registry" ? "an ENSv2 registry" : "a PermissionedResolver"}${
            kind === undefined ? "" : `; pass \`target: "${kind}"\` for its roles`
          }`
        }),
        ...context
      })
    }
  }
  if (root || parts === undefined) return { contract, resource: BigInt(0), anyId: null, owner: null, loaded }

  // Every version of a name's token id names the same entry; the labelhash is the one a caller can always derive.
  const anyId = hexToBigInt(parts.labelhash)
  const registry = { address: contract, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  if (loaded !== undefined && loaded.state.resource !== null) {
    return { contract, resource: loaded.state.resource, anyId, owner: loaded.state.owner, loaded }
  }

  // An explicit registry may not be the one holding the name: ask it.
  const { resource, owner } = yield* Effect.all({
    resource: readContract({ ...named, context }, { ...registry, functionName: "getResource", args: [anyId] }),
    owner: readContract({ ...named, context }, { ...registry, functionName: "getOwner", args: [anyId] })
  }, { concurrency: "unbounded" })

  return { contract, resource, anyId, owner: nonZero(owner), loaded }
})
