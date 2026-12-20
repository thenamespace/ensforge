import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address, Hex } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import { readRecordCopy, type RecordSelection } from "../records/copy.ts"
import { resolverCall } from "../records/write/calls.ts"
import type { Context, Inspection } from "./model.ts"
import { recordInventory } from "./recordInventory.ts"

/**
 * The records a migration writes on a name's new resolver, and the warnings about what it leaves behind.
 *
 * @internal
 */
export interface RecordsToCopy {
  readonly records: Records.Changes | undefined
  readonly warnings: ReadonlyArray<Plan.Warning>
}

// What `allowIncompleteRecords` copies without an indexer: the ENSIP-5 global keys, the ENSIP-18 profile keys and the
// common service keys; Bitcoin, Litecoin, Dogecoin, Solana, then the ETH address, common EVM chains (ENSIP-11) and the
// default EVM address.
const commonSelection: RecordSelection = {
  texts: [
    "avatar",
    "header",
    "display",
    "description",
    "email",
    "url",
    "location",
    "keywords",
    "notice",
    "phone",
    "name",
    "timezone",
    "pgp",
    "com.twitter",
    "com.x",
    "com.github",
    "com.discord",
    "com.reddit",
    "com.linkedin",
    "com.youtube",
    "org.telegram",
    "xyz.farcaster",
    "io.keybase",
    "org.matrix"
  ],
  coinTypes: [
    BigInt(60),
    BigInt(0),
    BigInt(2),
    BigInt(3),
    BigInt(501),
    ...Arr.map([10, 137, 324, 8453, 42161, 59144, 534352], (chainId) => BigInt(0x80000000 + chainId)),
    BigInt(0x80000000)
  ],
  contentHash: true,
  abi: false,
  interfaces: [],
  data: [],
  nameRecord: false,
  probe: true
}

// Setter calldata per resolver call: within one step's gas at the cost model's 700 gas per stored byte.
const maxRecordBytes = 12_000

const isEmpty = (changes: Records.Changes): boolean => Object.keys(changes).length === 0

/**
 * Which records a migration copies for a name, failing closed so a migration never silently drops one:
 *
 * 1. the caller's `records`, written as given;
 * 2. the indexer's record inventory, each value read from the ENSv1 resolver (L20: keys it cannot copy or read, or an
 *    inventory the indexer reports partial, fail with `RecordsUnknown` unless `allowIncompleteRecords`);
 * 3. without an indexer, `RecordsUnknown` (L19), or with `allowIncompleteRecords` the common keys.
 *
 * Records read from a resolver that is not one of ENS's public resolvers warn `RECORDS_FROM_CUSTOM_RESOLVER`. Values
 * are read from the resolver itself, never through a CCIP-Read gateway (X17): an off-chain resolver's keys are
 * unreadable.
 *
 * @internal
 */
export const recordsToCopy = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  given: Records.Changes | undefined
): Effect.fn.Return<RecordsToCopy, EnsforgeError.EnsforgeError> {
  const { reader } = context
  const name = inspection.status.name
  const resolver = inspection.status.resolver.current
  if (given !== undefined) return { records: isEmpty(given) ? undefined : given, warnings: [] }
  if (resolver === null) return { records: undefined, warnings: [] }

  const allowIncomplete = context.options.allowIncompleteRecords === true
  const recordsUnknown = (keys: ReadonlyArray<string>, detail: string) =>
    new MigrationError.MigrationError({
      reason: new MigrationError.RecordsUnknown({ name, keys, detail }),
      ...reader.context,
      ensName: name
    })

  const inventory = yield* recordInventory(reader, name)
  if (inventory === null && !allowIncomplete) {
    return yield* recordsUnknown(
      [],
      "no indexer lists its record keys; pass `records`, keep its resolver, or pass `allowIncompleteRecords`"
    )
  }

  const copy = yield* readRecordCopy(
    reader,
    resolver,
    inspection.parts,
    inventory === null ? commonSelection : { ...inventory.selection, probe: true }
  )
  // Without an inventory a common key the resolver has no profile for is simply not set; a public key still counts.
  const left = Arr.dedupe(
    inventory === null
      ? Arr.filter(copy.unreadable, (key) => key === "pubkey")
      : [...inventory.skipped, ...copy.unreadable]
  )
  if (inventory !== null && (left.length > 0 || !inventory.complete) && !allowIncomplete) {
    return yield* recordsUnknown(
      left,
      left.length > 0
        ? `${Arr.join(left, ", ")} cannot be copied`
        : "the indexer could not list every record key"
    )
  }

  const warnings: Array<Plan.Warning> = []
  if (left.length > 0) {
    warnings.push({
      code: "RECORDS_NOT_COPIED",
      message: `${name}'s ${Arr.join(left, ", ")} records are not copied; they stay on its ENSv1 resolver.`
    })
  }
  if (inventory === null || !inventory.complete) {
    warnings.push({
      code: "RECORDS_MAY_BE_INCOMPLETE",
      message: inventory === null
        ? `Only the common records of ${name} are copied; any other stays on its ENSv1 resolver.`
        : `The indexer could not list every record of ${name}; check its new profile.`
    })
  }
  const records = isEmpty(copy.changes) ? undefined : copy.changes
  if (records !== undefined && !inspection.publicResolver) {
    warnings.push({
      code: "RECORDS_FROM_CUSTOM_RESOLVER",
      message: `${name}'s records are read from its custom resolver ${resolver} and written on-chain; check its new `
        + "profile."
    })
  }

  return { records, warnings }
})

/**
 * The setter calls of a record copy as resolver calls, each a `multicall` of setters within one step's gas, so a large
 * profile spreads over several gas-packed steps.
 *
 * @internal
 */
export const recordWrites = (resolver: Address, setters: ReadonlyArray<Hex>): ReadonlyArray<Plan.Call> =>
  Arr.map(chunkByBytes(setters), (chunk) => resolverCall(resolver, chunk))

/**
 * Setters split, in order, into chunks of at most `maxRecordBytes` of calldata; a larger setter gets a chunk of its
 * own.
 *
 * @internal
 */
export const chunkByBytes = (setters: ReadonlyArray<Hex>): ReadonlyArray<ReadonlyArray<Hex>> =>
  Arr.reduce(setters, [] as ReadonlyArray<ReadonlyArray<Hex>>, (chunks, setter) => {
    const last = chunks.at(-1)
    const bytes = (setter.length - 2) / 2
    if (
      last !== undefined && Arr.reduce(last, bytes, (total, each) => total + (each.length - 2) / 2) <= maxRecordBytes
    ) {
      return [...chunks.slice(0, -1), [...last, setter]]
    }

    return [...chunks, [setter]]
  })
