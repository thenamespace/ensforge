import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import { read } from "./get.ts"

const decimal = /^\d+$/u

/**
 * A record schema: its fields, and the selection that reads them. Decimal coin keys read by coin type.
 *
 * @internal
 */
export const make = <const F extends Records.SchemaFields>(fields: F): Records.Schema<F> => ({
  fields,
  selection: {
    ...(fields.texts === undefined ? {} : { texts: Object.keys(fields.texts) }),
    ...(fields.addresses === undefined ? {} : {
      addresses: Object.keys(fields.addresses).map((coin) => decimal.test(coin) ? BigInt(coin) : coin)
    }),
    ...(fields.contentHash === true ? { contentHash: true } : {}),
    ...(fields.data === undefined ? {} : { data: Object.keys(fields.data) })
  }
})

/**
 * Decodes records `Records.get` read for a schema's selection into the schema's types. A record that is not set stays
 * `null`; one that does not decode fails with `ResolverError` (`RecordInvalid`).
 *
 * @internal
 */
export const decode = <S extends Records.Schema>(
  schema: S,
  records: Records.decodeTyped.Input,
  context: EnsforgeError.Context
): Result.Result<Records.Typed<S>, ResolverError.ResolverError> =>
  Result.gen(function*() {
    const invalid = (record: string, error: Schema.SchemaError) =>
      new ResolverError.ResolverError({
        reason: new ResolverError.RecordInvalid({ record, detail: error.message, cause: error }),
        ...context
      })
    const decodeEach = <E>(
      codecs: Readonly<Record<string, Schema.Codec<unknown, E>>> | undefined,
      values: Readonly<Record<string, E | null>> | undefined,
      record: string
    ) =>
      Result.all(
        Object.fromEntries(
          Object.entries(codecs ?? {}).map(([key, codec]) => {
            const value = values?.[key] ?? null

            return [
              key,
              value === null
                ? Result.succeed(null)
                : Result.mapError(Schema.decodeResult(codec)(value), (error) => invalid(`${record} ${key}`, error))
            ]
          })
        )
      )

    const { fields } = schema
    const texts = yield* decodeEach(fields.texts, records.texts, "text")
    const data = yield* decodeEach(fields.data, records.data, "data")

    return {
      resolver: records.resolver,
      ...(fields.texts === undefined ? {} : { texts }),
      ...(fields.addresses === undefined ? {} : {
        addresses: Object.fromEntries(
          Object.keys(fields.addresses).map((coin) => [coin, records.addresses?.[coin] ?? null])
        )
      }),
      ...(fields.contentHash === true ? { contentHash: records.contentHash ?? null } : {}),
      ...(fields.data === undefined ? {} : { data })
    } as Records.Typed<S>
  })

/**
 * Encodes a schema's typed changes into `Records.Changes`. `null` deletes a record and a record left out stays.
 * Fails with `InputError` (`InvalidRecordValue`) for a value its codec does not encode, or a record the schema does
 * not declare.
 *
 * @internal
 */
export const encode = <S extends Records.Schema>(
  schema: S,
  changes: Records.TypedChanges<S>,
  context: EnsforgeError.Context
): Result.Result<Records.Changes, InputError.InputError> =>
  Result.gen(function*() {
    const invalid = (record: string, input: unknown, detail: string, cause?: unknown) =>
      new InputError.InputError({
        reason: new InputError.InvalidRecordValue({ input, record, detail, cause }),
        ...context
      })
    const undeclared = (record: string, keys: ReadonlyArray<string>, declared: object | undefined) => {
      const key = keys.find((key) => declared === undefined || !Object.hasOwn(declared, key))

      return key === undefined
        ? Result.void
        : Result.fail(invalid(`${record} ${key}`, key, `the schema declares no ${record} record ${key}`))
    }
    const encodeEach = <E>(
      codecs: Readonly<Record<string, Schema.Codec<unknown, E>>> | undefined,
      values: Readonly<Record<string, unknown>> | undefined,
      record: string
    ): Result.Result<Readonly<Record<string, E | null>> | undefined, InputError.InputError> => {
      if (values === undefined) return Result.succeed(undefined)

      const entries = Object.entries(values).filter(([, value]) => value !== undefined)

      return Result.flatMap(undeclared(record, entries.map(([key]) => key), codecs), () =>
        Result.all(
          Object.fromEntries(entries.map(([key, value]) => {
            const codec = codecs?.[key]

            return [
              key,
              value === null || codec === undefined
                ? Result.succeed(null)
                : Result.mapError(
                  Schema.encodeResult(codec)(value),
                  (error) => invalid(`${record} ${key}`, value, error.message, error)
                )
            ]
          }))
        ))
    }

    const { fields } = schema
    const typed: {
      readonly texts?: Readonly<Record<string, unknown>> | undefined
      readonly addresses?: Readonly<Record<string, string | null | undefined>> | undefined
      readonly contentHash?: string | null | undefined
      readonly data?: Readonly<Record<string, unknown>> | undefined
    } = changes
    const texts = yield* encodeEach(fields.texts, typed.texts, "text")
    const data = yield* encodeEach(fields.data, typed.data, "data")
    const addresses = Object.entries(typed.addresses ?? {}).flatMap(([coin, address]) =>
      address === undefined ? [] : [[coin, address] as const]
    )
    yield* undeclared("address", addresses.map(([coin]) => coin), fields.addresses)
    if (typed.contentHash !== undefined && fields.contentHash !== true) {
      return yield* Result.fail(
        invalid("contentHash", typed.contentHash, "the schema declares no content hash record")
      )
    }

    return {
      ...(texts === undefined ? {} : { texts }),
      ...(typed.addresses === undefined ? {} : { addresses: Object.fromEntries(addresses) }),
      ...(typed.contentHash === undefined ? {} : { contentHash: typed.contentHash }),
      ...(data === undefined ? {} : { data })
    }
  })

/** @internal */
export const get = Effect.fn("Records.getTyped")(function*<S extends Records.Schema>(
  ens: Ensforge.Ensforge,
  options: Records.ReadParameters & { readonly schema: S }
): Effect.fn.Return<Records.Typed<S>, EnsforgeError.EnsforgeError> {
  const operation = "Records.getTyped"
  const { schema, ...parameters } = options
  const records = yield* read(ens, parameters, schema.selection, operation)

  return yield* Effect.fromResult(decode(schema, records, { operation, ensName: options.name, chainId: ens.chain.id }))
})
