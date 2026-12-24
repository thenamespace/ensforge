import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Name from "../../Name.ts"
import { sameAddress } from "../address.ts"
import { encode } from "../contentHash/contentHash.ts"
import { load } from "../name/load.ts"
import { partsOf } from "../name/parts.ts"
import { get as getRecords } from "../records/get.ts"
import type { Output as RecordsOutput } from "../records/plan.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Expectation } from "./model.ts"

/**
 * What the chain holds for a migrated name, as `verify` compares it with its expectation.
 *
 * @internal
 */
export interface Observed {
  readonly kind: Name.Kind
  readonly owner: Address | null
  readonly registry: Address | null
  readonly resolver: Address | null
  readonly subregistry: Address | null
  readonly subnames: ReadonlyArray<
    { readonly name: string; readonly protocol: "v1" | "v2"; readonly owner: Address | null }
  >
  /** The records read back, for the keys the migration copied; `undefined` when it copied none. */
  readonly records: RecordsOutput | undefined
}

// Resolvers store no difference between empty text and none, and reads answer `null` for both.
const lower = (value: string | null): string | null => value === null || value === "" ? null : Str.toLowerCase(value)

// One content hash has several URIs, such as a CIDv0 and its CIDv1: the bytes the resolver stores compare them.
const contentHashBytes = (uri: string | null): string | null =>
  uri === null ? null : Result.getOrElse(encode(uri), () => uri)

/**
 * The differences between a migrated name's state and its expectation, field by field. An expected `null` resolver or
 * subregistry is not checked: the migration left it to the contracts.
 *
 * @internal
 */
export const differencesOf = (
  expected: Expectation,
  observed: Observed
): ReadonlyArray<MigrationError.Difference> => {
  const { name } = expected
  const address = (field: string, want: Address | null, actual: Address | null) =>
    want === null || sameAddress(actual, want) ? [] : [{ name, field, expected: want, actual }]
  const record = (field: string, want: string | null, actual: string | null) =>
    lower(want) === lower(actual) ? [] : [{ name, field, expected: want, actual }]
  const copied = expected.records
  const read = observed.records

  return [
    ...(observed.kind === "v2-migrated"
      ? []
      : [{ name, field: "kind", expected: "v2-migrated", actual: observed.kind }]),
    ...address("owner", expected.owner, observed.owner),
    ...address("resolver", expected.resolver, observed.resolver),
    ...address("subregistry", expected.subregistry, observed.subregistry),
    // A registration into a registry without code succeeds silently, so each recreated subname is read back.
    ...Arr.flatMap(expected.subnames, (child) => {
      const found = Arr.findFirst(observed.subnames, (subname) => subname.name === child.name)
      const actual = Option.isSome(found) && found.value.protocol === "v2" ? found.value.owner : null

      return sameAddress(actual, child.owner)
        ? []
        : [{ name: child.name, field: "owner", expected: child.owner, actual }]
    }),
    ...(copied === undefined ? [] : [
      ...Arr.flatMap(
        Rec.toEntries(copied.texts ?? {}),
        ([key, value]) => record(`text:${key}`, value ?? null, read?.texts?.[key] ?? null)
      ),
      ...Arr.flatMap(
        Rec.toEntries(copied.addresses ?? {}),
        ([coin, value]) => record(`address:${coin}`, value, read?.addresses?.[coin] ?? null)
      ),
      ...Arr.flatMap(
        Rec.toEntries(copied.data ?? {}),
        ([key, value]) => record(`data:${key}`, value === "0x" ? null : value, read?.data?.[key] ?? null)
      ),
      ...(copied.contentHash === undefined
        ? []
        : contentHashBytes(copied.contentHash) === contentHashBytes(read?.contentHash?.uri ?? null)
        ? []
        : [{ name, field: "contentHash", expected: copied.contentHash, actual: read?.contentHash?.uri ?? null }]),
      ...(copied.nameRecord === undefined ? [] : record("nameRecord", copied.nameRecord, read?.nameRecord ?? null))
    ])
  ]
}

const observe = Effect.fnUntraced(function*(
  reader: Reader,
  expected: Expectation
): Effect.fn.Return<Observed, EnsforgeError.EnsforgeError> {
  const { kind, state } = yield* load(reader, partsOf(expected.name))
  const subnames = yield* Effect.forEach(
    expected.subnames,
    (child) =>
      Effect.map(
        load(reader, partsOf(child.name)),
        (loaded) => ({ name: child.name, protocol: loaded.state.protocol, owner: loaded.state.owner })
      ),
    { concurrency: "unbounded" }
  )
  const copied = expected.records
  const records = copied === undefined ? undefined : yield* getRecords(reader.ens, {
    name: expected.name,
    texts: Rec.keys(copied.texts ?? {}),
    // Copied coins are keyed by symbol or decimal coin type.
    addresses: Arr.map(Rec.keys(copied.addresses ?? {}), (coin) => /^\d+$/.test(coin) ? BigInt(coin) : coin),
    data: Rec.keys(copied.data ?? {}),
    ...(copied.contentHash === undefined ? {} : { contentHash: true as const }),
    ...(copied.nameRecord === undefined ? {} : { nameRecord: true as const })
  })

  return {
    kind,
    owner: state.owner,
    registry: state.registry,
    resolver: state.resolver,
    subregistry: state.subregistry,
    subnames,
    records
  }
})

/**
 * Checks each migrated name's ENSv2 state against its expectation once the migration confirmed, and fails with
 * `MigrationError` (`VerificationFailed`) listing every difference (D11.4). Returns what it read, in the order given.
 *
 * @internal
 */
export const verify = Effect.fnUntraced(function*(
  reader: Reader,
  expectations: ReadonlyArray<Expectation>
): Effect.fn.Return<ReadonlyArray<Observed>, EnsforgeError.EnsforgeError> {
  const observations = yield* Effect.forEach(expectations, (expected) => observe(reader, expected), {
    concurrency: "unbounded"
  })
  const differences = Arr.flatten(Arr.zipWith(expectations, observations, differencesOf))
  if (differences.length === 0) return observations

  return yield* new MigrationError.MigrationError({
    reason: new MigrationError.VerificationFailed({ differences }),
    ...reader.context
  })
})
