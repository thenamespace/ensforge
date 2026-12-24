import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Str from "effect/String"

import type * as IndexerModel from "../../../IndexerModel.ts"
import type * as Wire from "../wire/common.ts"

// From bigname's wire shapes to ensforge's answer models. The wire Schemas already decoded the values (bigints,
// checksummed addresses, hex), so mapping renames fields, fills defaults and narrows enum-like strings.

/** @internal */
export type Of<S extends { readonly Type: unknown }> = S["Type"]

/** @internal */
export const contract = (wire: Of<typeof Wire.ContractRef> | null | undefined): IndexerModel.ContractRef | null =>
  wire === null || wire === undefined ? null : { chainId: wire.chain_id, address: wire.address }

/**
 * `value` when it is one of `values`, otherwise `null`: a value an indexer adds later reads as unknown.
 *
 * @internal
 */
export const oneOf = <const A extends string>(values: ReadonlyArray<A>, value: string | null | undefined): A | null =>
  Option.getOrNull(Arr.findFirst(values, (candidate) => candidate === value))

/**
 * Object keys from bigname's `snake_case` to `camelCase`, recursively; the values are kept.
 *
 * @internal
 */
export const camelize = (value: unknown): unknown => {
  if (Arr.isArray(value)) return Arr.map(value, camelize)
  if (!Predicate.isObject(value) || Predicate.isFunction(value)) return value

  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [Str.snakeToCamel(key), camelize(entry)]))
}

const authorities: Readonly<Record<string, IndexerModel.Authority>> = {
  ens_v0: "ensV0",
  ens_v1: "ensV1",
  ens_v2: "ensV2"
}

/** @internal */
export const authority = (value: string | null | undefined): IndexerModel.Authority | null =>
  value === null || value === undefined ? null : Option.getOrNull(Rec.get(authorities, value))

/** @internal */
export const answerStatus = (value: string): IndexerModel.AnswerStatus =>
  oneOf(["ok", "notFound", "invalidName", "mismatch", "unsupported", "stale", "failed"], Str.snakeToCamel(value))
    ?? "failed"

/**
 * An answer's metadata; `chainId` picks `asOf` among the chains the answer read.
 *
 * @internal
 */
export const meta = (
  wire: Of<typeof Wire.Meta> | null | undefined,
  chainId: number,
  indexer: string
): IndexerModel.Meta => {
  const snapshots: Record<number, IndexerModel.Snapshot> = {}
  for (const [chain, asOf] of Object.entries(wire?.as_of ?? {})) {
    snapshots[Number(chain)] = {
      chainId: Number(chain),
      blockNumber: BigInt(asOf.block_number),
      blockHash: asOf.block_hash,
      timestamp: asOf.timestamp
    }
  }

  return {
    asOf: snapshots[chainId] ?? Object.values(snapshots)[0] ?? null,
    snapshots,
    asOfToken: wire?.as_of_token ?? null,
    completeness: oneOf(["full", "partial", "unsupported"], wire?.completeness) ?? "full",
    unsupportedReason: wire?.unsupported_reason ?? null,
    unsupportedFields: wire?.unsupported_fields ?? [],
    origin: oneOf(["indexed", "verified"], wire?.source),
    indexer
  }
}

/**
 * A page of `items`, with the envelope's page fields.
 *
 * @internal
 */
export const page = <A>(
  envelope: Wire.Envelope,
  items: ReadonlyArray<A>,
  chainId: number,
  indexer: string
): IndexerModel.Page<A> => ({
  ...meta(envelope.meta, chainId, indexer),
  items,
  cursor: envelope.page?.next_cursor ?? null,
  hasMore: envelope.page?.has_more ?? false,
  totalCount: envelope.page?.total_count ?? null
})

/** @internal */
export const big = (value: number | null | undefined): bigint | null =>
  value === null || value === undefined ? null : BigInt(value)
