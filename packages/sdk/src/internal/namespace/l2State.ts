import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt, labelhash, maxUint64 } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Name from "../../Name.ts"
import { nonZero } from "../address.ts"
import { plannedOf } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import { blockTimestamp, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * A name in an L2 namespace.
 *
 * @internal
 */
export type L2Location = Extract<Name.Location, { readonly kind: "l2" }>

/**
 * What an L2 holds about a name, in `Name.State`'s terms, and the fuses Linea Names' NameWrapper burned on it (`0`
 * elsewhere).
 *
 * @internal
 */
export type L2State =
  & Pick<
    Name.State,
    | "status"
    | "ttl"
    | "owner"
    | "registry"
    | "resolver"
    | "expiry"
    | "gracePeriodEnd"
    | "tokenId"
    | "wrapped"
    | "available"
    | "renewable"
  >
  & { readonly fuses: number }

// Within `grace` seconds after expiry only the holder can renew.
const statusAt = (now: bigint, expiry: bigint, grace: bigint): Name.Status =>
  now < expiry ? "registered" : now < expiry + grace ? "grace" : "expired"

// The fields every family fills alike. ensforge neither registers nor renews L2 names.
const fields = (
  state:
    & Omit<L2State, "available" | "renewable" | "wrapped" | "gracePeriodEnd" | "ttl" | "fuses">
    & Partial<Pick<L2State, "wrapped" | "gracePeriodEnd" | "ttl" | "fuses">>
): L2State => ({
  gracePeriodEnd: null,
  wrapped: false,
  ttl: null,
  fuses: 0,
  ...state,
  available: state.status === "available" || state.status === "expired",
  renewable: false
})

// A location whose family or registry the client's deployment lacks: there is nothing to read.
const unknown = (location: L2Location): L2State =>
  fields({ status: "available", owner: null, registry: location.registry, resolver: null, expiry: null, tokenId: null })

// The registry record, as the earlier writes of the same send leave it.
const recordIn = (reader: Reader, registry: Address, parts: Parts) =>
  Effect.all([
    readContract(reader, {
      address: registry,
      abi: Abis.v1.ensRegistry,
      functionName: "resolver",
      args: [parts.node],
      contractKind: "registry"
    }).pipe(Effect.map(nonZero)),
    readContract(reader, {
      address: registry,
      abi: Abis.v1.ensRegistry,
      functionName: "ttl",
      args: [parts.node],
      contractKind: "registry"
    }),
    plannedOf(reader, parts)
  ], { concurrency: "unbounded" }).pipe(
    Effect.map(([resolver, ttl, planned]) =>
      [
        planned.resolver === undefined ? resolver : nonZero(planned.resolver),
        planned.ttl ?? ttl
      ] as const
    )
  )

/**
 * Reads a name's owner, expiry and status on its L2 (`reader` is on that chain) in one batched round, at the L2's
 * block time:
 *
 * - Basenames: the BaseRegistrar holds second-level names, with a 90-day grace. Subnames are registry records that
 *   expire with their second-level name.
 * - Linea Names: every name is wrapped. Second-level names expire with the registrar (90-day grace), subnames with the
 *   NameWrapper.
 * - Celonames: the registry's `ownerOf`, zero once expired, and `expiries`. No grace.
 * - Durin: the registry's `owner`. Names never expire.
 * - Namespace: the parent's registry's `ownerOf` and `expiries`. No grace.
 *
 * @internal
 */
export const readL2State = Effect.fnUntraced(function*(
  reader: Reader,
  location: L2Location,
  parts: Parts
): Effect.fn.Return<L2State, EnsforgeError.EnsforgeError> {
  const namespaces = reader.ens.deployment.namespaces ?? {}
  const now = yield* blockTimestamp(reader)
  const tokenId = hexToBigInt(parts.node)
  // The name's first label sits directly under the namespace's parent.
  const secondLevel = parts.name === `${parts.label}.${location.parent}`

  switch (location.id) {
    case "basenames": {
      const basenames = namespaces.basenames
      if (basenames === undefined) return unknown(location)

      const { registry, baseRegistrar } = basenames.contracts
      const grace = BigInt(basenames.gracePeriod)
      const label = hexToBigInt(parts.labelhash)
      // A subname lives as long as the second-level name above it, whose registration the BaseRegistrar holds.
      const secondLevelLabel = parts.name.slice(0, -(location.parent.length + 1)).split(".").at(-1) ?? parts.label
      const [manager, [resolver, ttl], expiry, holder] = yield* Effect.all([
        readContract(reader, {
          address: registry,
          abi: Abis.v1.ensRegistry,
          functionName: "owner",
          args: [parts.node],
          contractKind: "registry"
        }),
        recordIn(reader, registry, parts),
        readContract(reader, {
          address: baseRegistrar,
          abi: Abis.basenames.interfaces.baseRegistrar,
          functionName: "nameExpires",
          args: [secondLevel ? label : hexToBigInt(labelhash(secondLevelLabel))],
          contractKind: "registrar"
        }),
        // `ownerOf` reverts once the name expires.
        secondLevel
          ? readContractOrUndefined(reader, {
            address: baseRegistrar,
            abi: Abis.basenames.interfaces.baseRegistrar,
            functionName: "ownerOf",
            args: [label],
            contractKind: "registrar"
          })
          : Effect.undefined
      ], { concurrency: "unbounded" })

      if (!secondLevel) {
        const owner = nonZero(manager)

        return fields({
          status: owner === null ? "available" : "registered",
          owner,
          registry,
          resolver,
          ttl,
          expiry: expiry === BigInt(0) ? null : expiry,
          tokenId: null
        })
      }

      return fields({
        status: expiry === BigInt(0) ? "available" : statusAt(now, expiry, grace),
        owner: nonZero(holder),
        registry,
        resolver,
        ttl,
        expiry: expiry === BigInt(0) ? null : expiry,
        gracePeriodEnd: expiry === BigInt(0) ? null : expiry + grace,
        tokenId: label
      })
    }

    case "linea": {
      const linea = namespaces.linea
      if (linea === undefined) return unknown(location)

      const { registry, baseRegistrar, nameWrapper } = linea.contracts
      const grace = BigInt(linea.gracePeriod)
      const [[holder, fuses, wrapperExpiry], [resolver, ttl], registrarExpiry] = yield* Effect.all([
        readContract(reader, {
          address: nameWrapper,
          abi: Abis.v1.nameWrapper,
          functionName: "getData",
          args: [tokenId],
          contractKind: "wrapper"
        }),
        recordIn(reader, registry, parts),
        secondLevel
          ? readContract(reader, {
            address: baseRegistrar,
            abi: Abis.v1.baseRegistrar,
            functionName: "nameExpires",
            args: [hexToBigInt(parts.labelhash)],
            contractKind: "registrar"
          })
          : Effect.succeed(BigInt(0))
      ], { concurrency: "unbounded" })
      const owner = nonZero(holder)

      if (secondLevel) {
        return fields({
          status: registrarExpiry === BigInt(0) ? "available" : statusAt(now, registrarExpiry, grace),
          owner,
          registry,
          resolver,
          expiry: registrarExpiry === BigInt(0) ? null : registrarExpiry,
          gracePeriodEnd: registrarExpiry === BigInt(0) ? null : registrarExpiry + grace,
          ttl,
          tokenId,
          wrapped: true,
          fuses
        })
      }

      // A wrapped subname keeps the NameWrapper's expiry, capped at its parent's. The NameWrapper drops the holder of an
      // expired subname only once its parent gave up control: otherwise the holder keeps the token and the name.
      const expiry = wrapperExpiry === BigInt(0) || wrapperExpiry >= maxUint64 ? null : wrapperExpiry

      return fields({
        status: owner !== null
          ? "registered"
          : expiry === null
          ? "available"
          : statusAt(now, expiry, BigInt(0)),
        owner,
        registry,
        resolver,
        ttl,
        expiry,
        tokenId,
        wrapped: owner !== null,
        fuses
      })
    }

    case "celonames":
    case "namespace": {
      const registry = location.registry
      if (registry === null) return unknown(location)

      const abi = location.id === "celonames"
        ? Abis.celonames.interfaces.registry
        : Abis.namespace.interfaces.ensNameRegistry
      const resolver = location.id === "celonames"
        ? registry
        : namespaces.namespace?.chains[location.chainId]?.publicResolver ?? null
      const [holder, expiry] = yield* Effect.all([
        readContractOrUndefined(reader, {
          address: registry,
          abi,
          functionName: "ownerOf",
          args: [tokenId],
          contractKind: "registry"
        }),
        readContract(reader, {
          address: registry,
          abi,
          functionName: "expiries",
          args: [parts.node],
          contractKind: "registry"
        })
      ], { concurrency: "unbounded" })
      const owner = nonZero(holder)
      // A Namespace parent's own token never expires.
      const expires = expiry !== BigInt(0) && expiry < maxUint64

      return fields({
        status: expires ? statusAt(now, expiry, BigInt(0)) : owner === null ? "available" : "registered",
        owner,
        registry,
        resolver,
        expiry: expires ? expiry : null,
        tokenId
      })
    }

    case "durin": {
      const registry = location.registry
      if (registry === null) return unknown(location)

      const owner = nonZero(
        yield* readContract(reader, {
          address: registry,
          abi: Abis.durin.interfaces.l2Registry,
          functionName: "owner",
          args: [parts.node],
          contractKind: "registry"
        })
      )

      return fields({
        status: owner === null ? "available" : "registered",
        owner,
        registry,
        resolver: registry,
        expiry: null,
        tokenId
      })
    }
  }
})
