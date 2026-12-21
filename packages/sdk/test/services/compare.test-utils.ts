import { ContentHash, type IndexerModel } from "@ensforge/sdk"
import { CoinType, Indexer, Name, Records } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Hex, isAddressEqual, isHex, maxUint64 } from "viem"

const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
  a === null || a === undefined || b === null || b === undefined
    ? (a ?? null) === (b ?? null)
    : isAddressEqual(a as Hex, b as Hex)

/**
 * The bigname statuses that describe each ensforge status: bigname calls a registration that ended `released` (also
 * once it was unregistered), and keeps `expired` for the window before that.
 */
const statusesFor: Readonly<Record<string, ReadonlyArray<IndexerModel.NameStatus>>> = {
  registered: ["active"],
  grace: ["active", "expired"],
  expired: ["expired", "released"],
  available: ["released", "unregistered"],
  reserved: ["active"]
}

/**
 * How `Indexer.getName` through bigname differs from `Name.get` at the block bigname indexed, one
 * `<label>: <field> …` entry per difference.
 *
 * @internal
 */
export const nameDifferences = Effect.fnUntraced(function*(label: string, name: string) {
  const indexed = yield* Indexer.getName({ name })
  const at = indexed?.asOf === null || indexed?.asOf === undefined ? {} : { blockNumber: indexed.asOf.blockNumber }
  const chain = yield* Effect.result(Name.get({ name, ...at }))
  if (Result.isFailure(chain)) return [`${label}: chain error ${chain.failure.code}`]

  const state = chain.success
  if (indexed === null) return state.status === "available" ? [] : [`${label}: not indexed`]

  const found: Array<string> = []
  if (indexed.status === null || !(statusesFor[state.status] ?? []).includes(indexed.status)) {
    found.push(`${label}: status ${indexed.status}, chain ${state.status}`)
  }
  if (!same(indexed.owner, state.owner)) found.push(`${label}: owner ${indexed.owner}, chain ${state.owner}`)

  // While ENSv1 decides a name, its registry resolver and registrar expiry are ENSv1 facts; the top-level fields
  // describe what ENSv2 serves (the reservation).
  const v1 = indexed.authority === "ensV1" || indexed.authority === "ensV0"
  const resolver = v1 ? indexed.ensV1?.resolver?.address : indexed.resolver?.address
  if (!same(resolver, state.resolver)) found.push(`${label}: resolver ${resolver}, chain ${state.resolver}`)

  // Relative to the chain's: absolute timestamps move whenever the devnet's setup adds a block.
  const expiry = (v1 ? indexed.ensV1?.expiresAt : undefined) ?? indexed.expiresAt
  if (state.expiry !== null && expiry !== state.expiry) {
    const offset = expiry === null
      ? "none"
      : expiry === maxUint64
      ? "never"
      : `${expiry > state.expiry ? "+" : ""}${expiry - state.expiry}s`
    found.push(`${label}: expiry ${offset} from the chain's`)
  }

  return found
})

/**
 * How `Indexer.getRecords` through bigname differs from what the name's resolver answers through `Records.get` at
 * the block bigname indexed, one `<label>: <record>` entry per difference. `null` when bigname serves no full record
 * inventory for the name, so there is nothing to compare.
 *
 * @internal
 */
export const recordDifferences = Effect.fnUntraced(function*(label: string, name: string) {
  const indexed = yield* Indexer.getRecords({ name })
  if (indexed === null || indexed.completeness !== "full") return null

  const answers = Object.entries(indexed.answers)
  if (answers.length === 0) return null

  const texts = answers.flatMap(([key]) => (Str.startsWith("text:")(key) ? [Str.slice(key, 5)] : []))
  const coins = answers.flatMap(([key]) => (Str.startsWith("addr:")(key) ? [BigInt(Str.slice(key, 5))] : []))
  // `Records.get` refuses content hashes of unknown codecs; those are compared as bytes by neither side.
  const contentHash = indexed.contentHash === null
    ? undefined
    : Result.getOrUndefined(ContentHash.decode(indexed.contentHash))

  const at = indexed.asOf === null ? {} : { blockNumber: indexed.asOf.blockNumber }
  const chain = yield* Effect.result(Records.get({ name, texts, addresses: coins, ...at }))
  if (Result.isFailure(chain)) return [`${label}: chain error ${chain.failure.code}`]

  const found: Array<string> = []
  for (const [key, { status }] of answers) {
    if (status !== "ok") found.push(`${label}: ${key} ${status}`)
  }
  for (const key of texts) {
    if (chain.success.texts[key] !== (indexed.texts[key] ?? null)) found.push(`${label}: text ${key}`)
  }
  // bigname serves the record's bytes; `Records.get` decodes them (a zero EVM address is `null`).
  for (const coin of coins) {
    const bytes = indexed.addresses[`${coin}`] ?? null
    const decoded = bytes !== null && isHex(bytes)
      ? yield* Effect.orElseSucceed(CoinType.decodeAddress(coin, bytes), () => null)
      : null
    const answer = chain.success.addresses[`${coin}`] ?? null
    if (Str.toLowerCase(decoded ?? "") !== Str.toLowerCase(answer ?? "")) {
      found.push(`${label}: addr ${coin} ${decoded}, chain ${answer}`)
    }
  }
  if (contentHash !== undefined) {
    const answer = yield* Effect.result(Records.get({ name, contentHash: true, ...at }))
    if (Result.isFailure(answer)) found.push(`${label}: contenthash chain error ${answer.failure.code}`)
    else if ((contentHash?.uri ?? null) !== (answer.success.contentHash?.uri ?? null)) {
      found.push(`${label}: contenthash`)
    }
  }

  return found
})
