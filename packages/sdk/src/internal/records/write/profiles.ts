import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import { type Address, decodeFunctionResult, encodeFunctionData, type Hex, zeroHash } from "viem"
import { getCode } from "viem/actions"

import type * as EnsforgeError from "../../../EnsforgeError.ts"
import type * as Plan from "../../../Plan.ts"
import type * as Records from "../../../Records.ts"
import type * as Resolver from "../../../Resolver.ts"
import { fromViem } from "../../errors/fromViem.ts"
import type { Parts } from "../../name/parts.ts"
import { describe, type Description } from "../../resolver/describe.ts"
import { readContractOrUndefined } from "../../rpc/readContract.ts"
import { blockOf, type Reader } from "../../rpc/reader.ts"
import type { Keying } from "./calls.ts"

/**
 * What a record write needs to know about the resolver it writes to: whether it has code, how its setters key a name,
 * what it is, and whether it answers ERC-165 at all.
 *
 * @internal
 */
export interface WriteTarget {
  readonly deployed: boolean
  readonly keying: Keying
  readonly description: Description
  readonly erc165: boolean
}

/**
 * Reads the write target of `resolver` for `node` in one batched round. The ERC-165 reads are bounded by the 30,000
 * gas EIP-165 allows `supportsInterface`.
 *
 * @internal
 */
export const readWriteTarget = (
  reader: Reader,
  resolver: Address,
  node: Hex
): Effect.Effect<WriteTarget, EnsforgeError.EnsforgeError> => {
  const supports = (interfaceId: Hex) =>
    readContractOrUndefined(reader, {
      address: resolver,
      abi: Abis.shared.erc165,
      functionName: "supportsInterface",
      args: [interfaceId],
      gas: BigInt(30_000)
    }).pipe(Effect.map((supported) => supported === true), Effect.orElseSucceed(() => false))

  return Effect.all({
    code: Effect.tryPromise({
      try: () => getCode(reader.client, { address: resolver, ...blockOf(reader) }),
      catch: (cause) => fromViem(cause, { ...reader.context, contract: resolver, functionName: "eth_getCode" })
    }),
    description: describe(reader, resolver, node),
    addressSetter: supports(InterfaceIds.resolver.addressSetter),
    erc165: supports(InterfaceIds.erc165)
  }, { concurrency: "unbounded" }).pipe(
    Effect.map(({ addressSetter, code, description, erc165 }) => ({
      deployed: code !== undefined && code !== "0x",
      keying: description.kind === "permissioned-resolver" || addressSetter ? "name" : "node",
      description,
      erc165
    }))
  )
}

/**
 * The first kind of record in `changes` the resolver does not take, named for an error, or `undefined` when it takes
 * them all.
 *
 * **Details**
 *
 * - A resolver without ERC-165 predates the profiles it would declare, except that it surely lacks `data`
 *   (ENSIP-24, newer than all of them): its other writes are left to the simulation.
 * - PermissionedResolvers store no public keys.
 * - Node-keyed resolvers clear by bumping the record version; older ones cannot clear.
 *
 * @internal
 */
export const unsupportedRecords = (
  target: WriteTarget,
  changes: Records.Changes,
  clear: boolean
): string | undefined => {
  const written: ReadonlyArray<readonly [keyof Resolver.Profiles, string, boolean]> = [
    ["text", "text records", Object.keys(changes.texts ?? {}).length > 0],
    ["addresses", "address records", Object.keys(changes.addresses ?? {}).length > 0],
    ["contentHash", "content hash records", changes.contentHash !== undefined],
    ["abi", "ABI records", changes.abi !== undefined],
    ["pubkey", "public key records", changes.pubkey !== undefined],
    ["name", "name records", changes.nameRecord !== undefined],
    ["interfaces", "interface records", Object.keys(changes.interfaces ?? {}).length > 0],
    ["data", "data records", Object.keys(changes.data ?? {}).length > 0]
  ]
  const { profiles, version } = target.description
  const missing = written.find(([profile, , isWritten]) =>
    isWritten && (target.erc165 || profile === "data") && !profiles[profile]
  )
  if (missing !== undefined) return missing[1]
  if (clear && target.erc165 && target.keying === "node" && version === null) return "clearing records"

  return undefined
}

/**
 * Whether the resolver already holds records for the name: a PermissionedResolver record set, or a record version
 * on a node-keyed resolver that has one. `undefined` when a node-keyed resolver cannot tell (no record versions).
 *
 * @internal
 */
export const holdsRecords = (
  reader: Reader,
  resolver: Address,
  parts: Parts,
  target: WriteTarget
): Effect.Effect<boolean | undefined, EnsforgeError.EnsforgeError> =>
  target.keying === "node"
    ? Effect.succeed(target.description.version === null ? undefined : true)
    : hasRecordSet(reader, resolver, parts.node)

/**
 * The warning when the name's first record on the resolver hides records it reads now: a PermissionedResolver answers a
 * name without a record set from its default one, the root name's, and any setter gives the name a set of its own.
 *
 * @internal
 */
export const defaultRecordWarnings = (
  reader: Reader,
  resolver: Address,
  parts: Parts,
  target: WriteTarget
): Effect.Effect<ReadonlyArray<Plan.Warning>, EnsforgeError.EnsforgeError> =>
  target.description.kind !== "permissioned-resolver"
    ? Effect.succeed([])
    : Effect.all(
      [hasRecordSet(reader, resolver, parts.node), hasRecordSet(reader, resolver, zeroHash)],
      { concurrency: "unbounded" }
    ).pipe(Effect.map(([own, byDefault]) =>
      own || !byDefault ? [] : [{
        code: "RECORDS_NOT_COPIED",
        message:
          `${parts.name} has no records of its own and reads the resolver's default record. This write gives it its own, `
          + "so the default's other records no longer show; write the ones to keep in the same call."
      }]
    ))

// Record ID 0: the node has no record set.
const hasRecordSet = (reader: Reader, resolver: Address, node: Hex) =>
  readContractOrUndefined(reader, {
    address: resolver,
    abi: Abis.v2.permissionedResolver,
    functionName: "getRecordId",
    args: [node]
  }).pipe(Effect.map((recordId) => recordId !== undefined && recordId !== BigInt(0)))

// ENSIP-4's content types, as the mask an ABI read accepts.
const allAbiContentTypes = BigInt(1 | 2 | 4 | 8)

/**
 * The ABI content types the resolver holds for the name, lowest first. The resolver answers the lowest stored type
 * within the mask asked for, so each answer is taken out of the mask until none is left. A PermissionedResolver
 * answers reads only through `resolve`.
 *
 * @internal
 */
export const storedAbiContentTypes = Effect.fnUntraced(function*(
  reader: Reader,
  resolver: Address,
  parts: Parts,
  keying: Keying
): Effect.fn.Return<ReadonlyArray<bigint>, EnsforgeError.EnsforgeError> {
  const types: Array<bigint> = []
  let mask = allAbiContentTypes
  while (mask !== BigInt(0)) {
    const stored = keying === "name"
      ? yield* readContractOrUndefined(reader, {
        address: resolver,
        abi: Abis.shared.extendedResolver,
        functionName: "resolve",
        args: [
          parts.dns,
          encodeFunctionData({ abi: Abis.shared.abiResolver, functionName: "ABI", args: [parts.node, mask] })
        ]
      }).pipe(
        Effect.map((answer) =>
          answer === undefined || answer === "0x"
            ? undefined
            : decodeFunctionResult({ abi: Abis.shared.abiResolver, functionName: "ABI", data: answer })
        )
      )
      : yield* readContractOrUndefined(reader, {
        address: resolver,
        abi: Abis.shared.abiResolver,
        functionName: "ABI",
        args: [parts.node, mask]
      })
    const type = stored?.[0] ?? BigInt(0)
    if (type === BigInt(0) || (mask & type) === BigInt(0)) break

    types.push(type)
    mask &= ~type
  }

  return types
})
