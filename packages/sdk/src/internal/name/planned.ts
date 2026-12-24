import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, concat, decodeAbiParameters, type Hex, hexToBigInt, keccak256, numberToHex } from "viem"
import { labelhash as labelhashOf, namehash } from "viem/ens"

import type * as Plan from "../../Plan.ts"
import type * as PlanError from "../../PlanError.ts"
import { nonZero } from "../address.ts"
import { decodeCall } from "../plan/decodeCall.ts"
import { earlierCalls, staleBy } from "../plan/earlier.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Parts } from "./parts.ts"
import { type NameData, RegistryStatus } from "./read.ts"

/**
 * What the earlier plans of a send leave in a name's registry entry; a field they do not set is absent. `owner` is the
 * account an ENSv1 registry or NameWrapper records, the zero address once the entry is removed.
 *
 * @internal
 */
export interface Planned {
  readonly owner?: Address | undefined
  /** Set with `owner`: whether its NameWrapper token moves, which leaves the registry record with the NameWrapper. */
  readonly tokenMoves?: boolean | undefined
  readonly resolver?: Address | undefined
  readonly ttl?: bigint | undefined
  readonly subregistry?: Address | undefined
}

// `key` is how the called contract names the entry: its node, its DNS-encoded name, or its label in that contract.
interface EntryWrite {
  readonly key: string
  readonly change: Planned
}

// ENSv2 registries read the low 32 bits of a token id as its version: every version names the same label.
const labelKey = (contract: Address, id: bigint): string => `${contract.toLowerCase()}:${id >> BigInt(32)}`

const nodeOf = (parentNode: Hex, labelhash: Hex): Hex => keccak256(concat([parentNode, labelhash]))

const nameWrapperWrite = (data: Hex): Option.Option<EntryWrite> =>
  Option.flatMap(decodeCall(Abis.v1.nameWrapper, data), (call): Option.Option<EntryWrite> => {
    switch (call.functionName) {
      case "setResolver":
        return Option.some({ key: call.args[0], change: { resolver: call.args[1] } })
      case "setTTL":
        return Option.some({ key: call.args[0], change: { ttl: call.args[1] } })
      case "setRecord": {
        const [node, owner, resolver, ttl] = call.args

        return Option.some({ key: node, change: { owner, resolver, ttl } })
      }
      case "setSubnodeOwner": {
        const [parentNode, label, owner] = call.args

        return Option.some({ key: nodeOf(parentNode, labelhashOf(label)), change: { owner } })
      }
      case "setSubnodeRecord": {
        const [parentNode, label, owner, resolver, ttl] = call.args

        return Option.some({ key: nodeOf(parentNode, labelhashOf(label)), change: { owner, resolver, ttl } })
      }
      // An ENSv2 registry's transfer has this signature too: its token ids are no nodes, so no name takes them.
      case "safeTransferFrom":
        return Option.some({
          key: numberToHex(call.args[2], { size: 32 }),
          change: { owner: call.args[1], tokenMoves: true }
        })
      case "wrap": {
        const [name, owner, resolver] = call.args

        return Option.some({ key: name, change: { owner, ...resolverSet(resolver) } })
      }
      case "unwrap": {
        const [parentNode, labelhash, owner] = call.args

        return Option.some({ key: nodeOf(parentNode, labelhash), change: { owner } })
      }
      case "unwrapETH2LD": {
        const [labelhash, , owner] = call.args

        return Option.some({ key: nodeOf(namehash("eth"), labelhash), change: { owner } })
      }
      default:
        return Option.none()
    }
  })

// Wrapping keeps the resolver unless it is given one.
const resolverSet = (resolver: Address): Planned => nonZero(resolver) === null ? {} : { resolver }

const registrarWrite = ({ data, to }: Plan.Call): Option.Option<EntryWrite> =>
  Option.flatMap(decodeCall(Abis.v1.baseRegistrar, data), (call): Option.Option<EntryWrite> => {
    if (call.functionName === "reclaim") {
      return Option.some({ key: labelKey(to, call.args[0]), change: { owner: call.args[1] } })
    }
    // A plain transfer leaves the registry record alone; one that wraps carries the NameWrapper's arguments.
    if (call.functionName !== "safeTransferFrom" || call.args.length !== 4) return Option.none()

    const [, , id, wrapping] = call.args

    return Option.map(
      Result.getSuccess(Result.try(() =>
        decodeAbiParameters(
          [{ type: "string" }, { type: "address" }, { type: "uint16" }, { type: "address" }],
          wrapping
        )
      )),
      ([, owner, , resolver]) => ({ key: labelKey(to, id), change: { owner, ...resolverSet(resolver) } })
    )
  })

const registryWrite = ({ data, to }: Plan.Call): Option.Option<EntryWrite> =>
  Option.orElse(
    Option.flatMap(decodeCall(Abis.v1.ensRegistry, data), (call): Option.Option<EntryWrite> => {
      switch (call.functionName) {
        case "setOwner":
          return Option.some({ key: call.args[0], change: { owner: call.args[1] } })
        case "setSubnodeOwner": {
          const [parentNode, labelhash, owner] = call.args

          return Option.some({ key: nodeOf(parentNode, labelhash), change: { owner } })
        }
        case "setSubnodeRecord": {
          const [parentNode, labelhash, owner, resolver, ttl] = call.args

          return Option.some({ key: nodeOf(parentNode, labelhash), change: { owner, resolver, ttl } })
        }
        default:
          return Option.none()
      }
    }),
    () =>
      Option.flatMap(decodeCall(Abis.v2.permissionedRegistry, data), (call): Option.Option<EntryWrite> => {
        switch (call.functionName) {
          case "setResolver":
            return Option.some({ key: labelKey(to, call.args[0]), change: { resolver: call.args[1] } })
          case "setSubregistry":
            return Option.some({ key: labelKey(to, call.args[0]), change: { subregistry: call.args[1] } })
          default:
            return Option.none()
        }
      })
  )

// Every planner of a long send asks about its own names: each call is decoded once.
const writes = new WeakMap<Plan.Call, Option.Option<EntryWrite>>()

const entryWriteOf = (call: Plan.Call): Option.Option<EntryWrite> => {
  const known = writes.get(call)
  if (known !== undefined) return known

  const write = nameWrapperWrite(call.data).pipe(
    Option.orElse(() => registrarWrite(call)),
    Option.orElse(() => registryWrite(call))
  )
  writes.set(call, write)

  return write
}

/**
 * What the earlier plans of the send leave in the entry of the name `parts`, on the reader's chain. `contracts` are the
 * ones that name it by its label alone: the ENSv2 registry it is in, and the registrar that holds its token.
 *
 * @internal
 */
export const plannedEntry = (
  reader: Reader,
  parts: Parts,
  contracts: ReadonlyArray<Address | undefined> = []
): Planned => {
  const label = hexToBigInt(parts.labelhash)
  const keys = new Set([
    parts.node,
    parts.dns,
    ...Arr.flatMap(contracts, (contract) => contract === undefined ? [] : [labelKey(contract, label)])
  ])

  return Arr.reduce(
    Arr.filter(Arr.getSomes(Arr.map(earlierCalls(reader), entryWriteOf)), ({ key }) => keys.has(key)),
    {} as Planned,
    (planned, { change }) => ({
      ...planned,
      ...(change.owner === undefined ? {} : { tokenMoves: false }),
      ...change
    })
  )
}

/**
 * A name's registry data as the earlier plans of the send leave it, beside what they change. The owner stays as read:
 * who holds a name decides who may write it, so a planner that depends on it checks `planned.owner` itself.
 *
 * @internal
 */
export const applyPlanned = (
  reader: Reader,
  data: NameData
): { readonly data: NameData; readonly planned: Planned } => {
  const { parts, v1, v2 } = data
  // A name on ENSv1 may have a reservation in ENSv2, which its ENSv1 writes leave alone.
  const onV2 = v2?.state.status === RegistryStatus.registered
  const planned = plannedEntry(reader, parts, [
    v2?.registry,
    parts.isEth2ld ? reader.ens.deployment.v1?.contracts.baseRegistrar : undefined
  ])

  return {
    planned,
    data: {
      ...data,
      v1: v1 === undefined || onV2
        ? v1
        : { ...v1, resolver: planned.resolver ?? v1.resolver, ttl: planned.ttl ?? v1.ttl },
      v2: v2 === undefined ? undefined : {
        ...v2,
        resolver: (onV2 ? planned.resolver : undefined) ?? v2.resolver,
        subregistry: planned.subregistry ?? v2.subregistry
      }
    }
  }
}

/**
 * Whether an earlier plan of the send may change the subregistry of the name `parts`, going by its label alone.
 *
 * @internal
 */
export const maySetSubregistry = (reader: Reader, parts: Parts): boolean => {
  const label = `:${hexToBigInt(parts.labelhash) >> BigInt(32)}`

  return Arr.some(
    Arr.getSomes(Arr.map(earlierCalls(reader), entryWriteOf)),
    ({ change, key }) => change.subregistry !== undefined && key.endsWith(label)
  )
}

/**
 * The refusal of a write on `name`, whose parent an earlier plan of the send gives another subregistry than `registry`.
 *
 * @internal
 */
export const movedRegistry = (
  reader: Reader,
  { name, parent, registry }: { readonly name: string; readonly parent: string; readonly registry: Address }
): PlanError.PlanError =>
  staleBy(
    reader,
    `an earlier write of the same send changes the subregistry of ${parent}, which holds ${name}; send that one first`,
    registry
  )

/**
 * Fails with `PlanStale` when an earlier plan of the send changes the owner of `name`, for a write that would put back
 * the owner it read.
 *
 * @internal
 */
export const requireSameOwner = (
  reader: Reader,
  name: string,
  { owner }: Planned
): Effect.Effect<void, PlanError.PlanError> =>
  owner === undefined
    ? Effect.void
    : Effect.fail(staleBy(
      reader,
      `an earlier write of the same send changes the owner of ${name}, which this one would undo; make both changes in `
        + "one `Subname.update`, or send that one first"
    ))
