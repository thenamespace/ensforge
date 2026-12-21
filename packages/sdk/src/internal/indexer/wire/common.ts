import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"
import { type Address as ViemAddress, getAddress, type Hex as ViemHex, isAddress, isHex } from "viem"

import * as IndexerError from "../../../IndexerError.ts"

// bigname's REST shapes, which every compatible indexer shares (Goldsky serves the same routes with fewer fields).
// Each Struct is annotated with the OpenAPI component it decodes, and `scripts openapi check` checks its fields
// against the pinned snapshots. Only identity fields are required: a field an indexer leaves out decodes as absent,
// and unknown fields are ignored. Enum-like strings stay strings, so a new value upstream does not fail a whole page.

/**
 * An optional field that may also be `null`.
 *
 * @internal
 */
export const optional = <S extends Schema.Top>(schema: S) => Schema.optional(Schema.NullOr(schema))

const ChecksummedAddress = Schema.String.pipe(
  Schema.refine((s): s is ViemAddress => isAddress(s, { strict: true }), { expected: "a checksummed address" })
)

/**
 * An address, decoded to its checksummed form (indexers send addresses in lowercase).
 *
 * @internal
 */
export const Address = Schema.String.pipe(
  Schema.check(Schema.makeFilter<string>((s) => isAddress(s, { strict: false }) || "Expected an address")),
  Schema.decodeTo(
    ChecksummedAddress,
    SchemaTransformation.transform<string, string>({ decode: (s) => getAddress(s), encode: (s) => s })
  )
)

/**
 * Hex data, such as a hash.
 *
 * @internal
 */
export const Hex = Schema.String.pipe(Schema.refine((s): s is ViemHex => isHex(s), { expected: "hex data" }))

/**
 * A decimal string, such as Unix seconds or a token id, decoded exactly as a `bigint`.
 *
 * @internal
 */
export const Decimal = Schema.BigIntFromString

/**
 * An integer the indexer sends as a JSON number, such as a block number or a count.
 *
 * @internal
 */
export const Int = Schema.Int

/** @internal */
export const ContractRef = Schema.Struct({ chain_id: Int, address: Address }).annotate({ identifier: "ContractRef" })

/** @internal */
export const AsOf = Schema.Struct({ block_number: Int, block_hash: Hex, timestamp: Decimal }).annotate({
  identifier: "AsOf"
})

/** @internal */
export const Meta = Schema.Struct({
  as_of: optional(Schema.Record(Schema.String, AsOf)),
  as_of_token: optional(Schema.String),
  completeness: optional(Schema.String),
  source: optional(Schema.String),
  unsupported_reason: optional(Schema.String),
  unsupported_fields: optional(Schema.Array(Schema.String))
}).annotate({ identifier: "Meta" })

/** @internal */
export const Page = Schema.Struct({
  next_cursor: optional(Schema.String),
  has_more: optional(Schema.Boolean),
  total_count: optional(Int)
}).annotate({ identifier: "Page" })

/**
 * `{ data, meta, page }`, as every route answers.
 *
 * @internal
 */
export const envelope = <S extends Schema.Top>(data: S) =>
  Schema.Struct({ data, meta: optional(Meta), page: optional(Page) })

/**
 * An answer's envelope fields besides its data.
 *
 * @internal
 */
export interface Envelope {
  readonly meta?: typeof Meta.Type | null | undefined
  readonly page?: typeof Page.Type | null | undefined
}

/**
 * Decodes a response body; a mismatch fails with `IndexerResponseInvalid`.
 *
 * @internal
 */
export const decode = <S extends Schema.Constraint & { readonly DecodingServices: never }>(
  schema: S,
  body: unknown,
  origin: { readonly indexer: string; readonly route: string }
): Effect.Effect<S["Type"], IndexerError.IndexerError> =>
  Effect.mapError(
    Schema.decodeUnknownEffect(schema)(body),
    (cause) =>
      new IndexerError.IndexerError({
        reason: new IndexerError.IndexerResponseInvalid({ ...origin, detail: cause.message, cause })
      })
  )
