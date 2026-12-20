import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import { type Address, encodeAbiParameters, encodeFunctionData, getAbiItem, hexToBigInt, zeroAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import { maxWrappedPerTransfer } from "./gas.ts"
import type { Context, Contribution, Expectation, Inspection, Part } from "./model.ts"
import { predictWrapperRegistry } from "./wrapperRegistry.ts"

// `LibMigration.Data`: the transfer data both migration controllers and WrapperRegistry decode.
const [, migrationDataList] = getAbiItem({
  abi: Abis.v2.unlockedMigrationController,
  name: "finishERC1155Migration"
}).inputs
const migrationData = { type: "tuple", components: migrationDataList.components } as const

/**
 * One name's token transfer: what it sends, from whom, to which controller or registry, and the `LibMigration.Data`
 * it carries.
 *
 * @internal
 */
export interface Move {
  readonly name: string
  readonly depth: number
  /** A NameWrapper token (its id is the node), else a BaseRegistrar token (its id is the labelhash). */
  readonly wrapped: boolean
  readonly tokenId: bigint
  readonly holder: Address
  readonly target: Address
  readonly data: {
    readonly label: string
    readonly owner: Address
    readonly subregistry: Address
    readonly resolver: Address
  }
}

/**
 * The token transfers that move `moves`, in order: one ERC-721 `safeTransferFrom` per unwrapped name, and one ERC-1155
 * transfer per holder and target for wrapped names, batched up to `maxWrappedPerTransfer` tokens so each fits a step.
 * Each call is a `migrate` part at its names' depth.
 *
 * @internal
 */
export const transferParts = (
  contracts: { readonly baseRegistrar: Address; readonly nameWrapper: Address },
  moves: ReadonlyArray<Move>
): ReadonlyArray<Part> => {
  const part = (move: Move, call: Plan.Call): Part => ({
    kind: "migrate",
    name: move.name,
    depth: move.depth,
    calls: [call]
  })
  const unwrapped = Arr.map(
    Arr.filter(moves, (move) => !move.wrapped),
    (move) =>
      part(move, {
        to: contracts.baseRegistrar,
        data: encodeFunctionData({
          abi: Abis.v1.baseRegistrar,
          functionName: "safeTransferFrom",
          args: [
            move.holder,
            move.target,
            move.tokenId,
            encodeAbiParameters([migrationData], [move.data])
          ]
        }),
        value: BigInt(0)
      })
  )
  // A NameWrapper batch has one holder and one receiver; names of one depth share a receiver.
  const groups = Arr.groupBy(
    Arr.filter(moves, (move) => move.wrapped),
    (move) => `${move.depth}:${move.holder.toLowerCase()}:${move.target.toLowerCase()}`
  )
  const wrapped = Arr.flatMap(
    Arr.flatMap(Object.values(groups), (group) => Arr.chunksOf(group, maxWrappedPerTransfer)),
    ([first, ...rest]) => {
      const batch = [first, ...rest]

      return [part(first, {
        to: contracts.nameWrapper,
        data: rest.length === 0
          ? encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "safeTransferFrom",
            args: [
              first.holder,
              first.target,
              first.tokenId,
              BigInt(1),
              encodeAbiParameters([migrationData], [first.data])
            ]
          })
          : encodeFunctionData({
            abi: Abis.v1.nameWrapper,
            functionName: "safeBatchTransferFrom",
            args: [
              first.holder,
              first.target,
              Arr.map(batch, (move) => move.tokenId),
              Arr.map(batch, () => BigInt(1)),
              encodeAbiParameters([migrationDataList], [Arr.map(batch, (move) => move.data)])
            ]
          }),
        value: BigInt(0)
      })]
    }
  )

  return Arr.sort([...unwrapped, ...wrapped], Order.mapInput(Order.Number, (each: Part) => each.depth))
}

/**
 * The registry a migrating name lands in: the ETHRegistry for a `.eth` second-level name, and its parent's
 * WrapperRegistry for a locked child, predicted when the parent moves in the same run (its WrapperRegistry is deployed
 * by the registry the parent lands in). `undefined` when the parent is on ENSv2 without one.
 *
 * @internal
 */
export const landingRegistry = (
  context: Context,
  inspection: Inspection
): Effect.Effect<Address | undefined, EnsforgeError.EnsforgeError> => {
  const v2 = context.reader.ens.deployment.v2
  if (v2 === undefined) return Effect.undefined
  if (inspection.status.route !== "locked-child") return Effect.succeed(v2.contracts.ethRegistry)

  const name = inspection.parts.name
  const parent = Arr.findFirst(
    context.inspections,
    (each) => each.parts.name === name.slice(name.indexOf(".") + 1) && each.status.status !== "migrated"
  )
  if (parent._tag === "None") return Effect.succeed(inspection.loaded.data.v2?.registry)

  return Effect.flatMap(landingRegistry(context, parent.value), (holding) =>
    holding === undefined
      ? Effect.undefined
      : predictWrapperRegistry(context.reader, parent.value.parts, holding))
}

/**
 * Plans the token transfers of the names that move in this run, parents before their locked children: an unwrapped or
 * unlocked name goes to UnlockedMigrationController, a locked one to LockedMigrationController, and a locked child to
 * its parent's WrapperRegistry (predicted when the parent moves in the same run). Each carries its new owner, the
 * resolver the resolver planner chose and the subregistry the recreation planner deployed.
 *
 * @internal
 */
export const planMoves = Effect.fnUntraced(function*(
  context: Context,
  moves: ReadonlyArray<{ readonly inspection: Inspection; readonly expectation: Partial<Expectation> }>
): Effect.fn.Return<Contribution, EnsforgeError.EnsforgeError> {
  const { reader } = context
  const v1 = reader.ens.deployment.v1?.contracts
  const v2 = reader.ens.deployment.v2
  if (v1 === undefined || v2 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 migration" }),
      ...reader.context
    })
  }

  const planned = yield* Effect.forEach(
    moves,
    Effect.fnUntraced(function*({ expectation, inspection }) {
      const route = inspection.status.route
      const target = route === "unwrapped" || route === "wrapped-unlocked"
        ? v2.migration.unlockedMigrationController
        : route === "wrapped-locked"
        ? v2.migration.lockedMigrationController
        : yield* landingRegistry(context, inspection)
      if (target === undefined) {
        return yield* new MigrationError.MigrationError({
          reason: new MigrationError.NotEligible({ name: inspection.parts.name, blockers: ["parent-not-migrated"] }),
          ...reader.context
        })
      }

      return {
        name: inspection.parts.name,
        depth: inspection.depth,
        wrapped: route !== "unwrapped",
        tokenId: hexToBigInt(route === "unwrapped" ? inspection.parts.labelhash : inspection.node),
        // In grace the registrar reports no holder: the renewal in this plan comes first, sent by the sender.
        holder: inspection.holder ?? context.sender,
        target,
        data: {
          label: inspection.parts.label,
          owner: context.options.owner ?? inspection.holder ?? context.sender,
          subregistry: expectation.subregistry ?? zeroAddress,
          // The resolver planner leaves `null` for no resolver.
          resolver: expectation.resolver === undefined
            ? inspection.status.resolver.current ?? zeroAddress
            : expectation.resolver ?? zeroAddress
        }
      } satisfies Move
    })
  )

  return {
    parts: transferParts(v1, planned),
    deploys: [],
    warnings: [],
    leftBehind: [],
    expectation: {}
  }
})
