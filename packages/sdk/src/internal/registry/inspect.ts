import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Abi, type Address, type ContractFunctionName, isAddressEqual } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import type * as Registry from "../../Registry.ts"
import { nonZero, requireAddress } from "../address.ts"
import { dnsDecode } from "../name/dns.ts"
import { implementationOf } from "../rpc/implementation.ts"
import { type Parameters, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { findRegistry } from "./target.ts"

// A read that answers `undefined` when the contract reverts, has no such function, or has no code: an address the
// caller gives may be anything.
const optional = <const A extends Abi, F extends ContractFunctionName<A, "pure" | "view">>(
  reader: Reader.Reader,
  parameters: Parameters<A, F>
) =>
  readContractOrUndefined(reader, parameters).pipe(
    Effect.catchIf(
      (error) => error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed",
      () => Effect.undefined
    )
  )

/**
 * Which build a registry runs: `latest` is its kind's latest implementation, `earlier` and `untrusted` are listed in
 * `earlier`.
 *
 * @internal
 */
export const buildOf = (
  implementation: Address | null,
  latest: Address | null,
  earlier: ReadonlyArray<Deployments.EarlierImplementation>
): Registry.Build | null => {
  if (implementation === null || latest === null) return null
  if (isAddressEqual(implementation, latest)) return "latest"

  const listed = earlier.find((build) => isAddressEqual(build.address, implementation))
  if (listed === undefined) return "unlisted"

  return listed.acceptsAnyUpgrade ? "untrusted" : "earlier"
}

/**
 * Describes an ENSv2 registry in two batched rounds: its kind, implementation, parent, canonical name, URI and
 * emancipation, then whether the deployment's latest implementation would take an upgrade from it.
 *
 * **Details**
 *
 * Two checks gate an upgrade. The verifiable proxy requires `latest.canUpgradeFrom(current)`. The registry requires
 * the `upgrade` root role and, once emancipated, a target its `UPGRADE_SET` includes. Implementations before
 * contracts-v2 #505 are accepted by no later one (KL-23).
 *
 * @internal
 */
export const inspect = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  address: Address,
  account: Address | undefined
): Effect.fn.Return<Registry.Info, EnsforgeError.EnsforgeError> {
  const v2 = reader.ens.deployment.v2
  const registry = { address, abi: Abis.v2.userRegistry } as const

  const read = yield* Effect.all({
    implementation: implementationOf(reader, address),
    permissioned: optional(reader, {
      ...registry,
      functionName: "supportsInterface",
      args: [InterfaceIds.registry.permissionedRegistry]
    }),
    wrapper: optional(reader, {
      ...registry,
      functionName: "supportsInterface",
      args: [InterfaceIds.registry.wrapperRegistry]
    }),
    parent: optional(reader, { ...registry, functionName: "getParent" }),
    emancipated: optional(reader, { ...registry, functionName: "isEmancipated" }),
    uri: optional(reader, { ...registry, functionName: "getURI" }),
    upgradeSet: optional(reader, { ...registry, functionName: "UPGRADE_SET" }),
    canonical: v2 === undefined ? Effect.undefined : optional(reader, {
      address: v2.contracts.universalHelper,
      abi: Abis.v2.universalHelper,
      functionName: "findCanonicalName",
      args: [address]
    }),
    upgrader: account === undefined
      ? Effect.undefined
      : optional(reader, { ...registry, functionName: "hasRootRoles", args: [Roles.registry.upgrade, account] })
  }, { concurrency: "unbounded" })

  const kind: Registry.Kind = v2 !== undefined && isAddressEqual(address, v2.contracts.rootRegistry)
    ? "root"
    : v2 !== undefined && isAddressEqual(address, v2.contracts.ethRegistry)
    ? "eth"
    : read.wrapper === true
    ? "wrapper"
    : read.permissioned === true
    ? "user"
    : "unknown"
  const latest = kind === "user"
    ? v2?.implementations.userRegistry ?? null
    : kind === "wrapper"
    ? v2?.implementations.wrapperRegistry ?? null
    : null
  const emancipated = read.emancipated === true
  const upgradeSet = nonZero(read.upgradeSet)
  const { implementation } = read

  const blocker = yield* Effect.gen(
    function*(): Effect.fn.Return<Registry.UpgradeBlocker | null, EnsforgeError.EnsforgeError> {
      if (latest === null || implementation === null) return "not-upgradeable"
      if (isAddressEqual(latest, implementation)) return "up-to-date"

      const { accepts, listed } = yield* Effect.all({
        accepts: optional(reader, {
          address: latest,
          abi: Abis.v2.userRegistry,
          functionName: "canUpgradeFrom",
          args: [implementation]
        }),
        listed: !emancipated || upgradeSet === null ? Effect.succeed(true) : optional(reader, {
          address: upgradeSet,
          abi: Abis.v2.permissionedAddressSet,
          functionName: "includes",
          args: [latest]
        })
      }, { concurrency: "unbounded" })
      if (accepts !== true || listed !== true) return "not-approved"

      return read.upgrader === false ? "unauthorized" : null
    }
  )

  const canonicalName = read.canonical === undefined || read.canonical === "0x"
    ? null
    : Result.getOrNull(dnsDecode(read.canonical))
  const parent = nonZero(read.parent?.[0])

  return {
    address,
    kind,
    implementation,
    parent: parent === null || read.parent === undefined ? null : { registry: parent, label: read.parent[1] },
    canonicalName: canonicalName === "" ? null : canonicalName,
    uri: read.uri === undefined || read.uri[0] === "" ? null : read.uri[0],
    renderer: nonZero(read.uri?.[1]),
    emancipated,
    build: buildOf(implementation, latest, kind === "user" ? v2?.earlierImplementations?.userRegistry ?? [] : []),
    upgrade: { latest, eligible: blocker === null, blocker }
  }
})

/** @internal */
export const get = Effect.fn("Registry.get")(function*(
  ens: Ensforge.Ensforge,
  options: Registry.get.Parameters
): Effect.fn.Return<Registry.Info | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Registry.get", ensName: options.name }
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const account = options.account === undefined
    ? undefined
    : yield* Effect.fromResult(requireAddress(options.account, "account", context))

  const address = yield* findRegistry(reader, options)
  if (address !== null) return yield* inspect(reader, address, account)
  if (options.strict !== true) return null

  return yield* new NameError.NameError({
    reason: new NameError.RegistryNotFound({ detail: "the name has no subregistry" }),
    ...reader.context
  })
})
