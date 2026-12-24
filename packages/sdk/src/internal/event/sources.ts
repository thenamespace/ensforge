import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import {
  type AbiEvent,
  type Address,
  getAddress,
  type Hex,
  isAddressEqual,
  type Log,
  numberToHex,
  pad,
  slice,
  toEventSelector
} from "viem"
import { namehash } from "viem/ens"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { nonZero } from "../address.ts"
import type { Loaded } from "../name/load.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import { type BlockRange, inChainOrder, type LogQuery, scanLogs, type Scanner } from "./scan.ts"

/**
 * Topic 0 of every variant of the named events: `NameRegistered`, for one, has four.
 *
 * @internal
 */
export const topics = (...names: ReadonlyArray<string>): Array<Hex> =>
  Arr.map(
    Arr.filter(Abis.shared.events as ReadonlyArray<AbiEvent>, (item) => names.includes(item.name)),
    (item) => toEventSelector(item)
  )

const nodeKeyedResolverEvents = topics(
  "Approved",
  "AddrChanged",
  "AddressChanged",
  "TextChanged",
  "ContenthashChanged",
  "ContentChanged",
  "ABIChanged",
  "InterfaceChanged",
  "NameChanged",
  "PubkeyChanged",
  "DataChanged",
  "VersionChanged"
)
const recordKeyedRecordEvents = topics(
  "AddressUpdated",
  "TextUpdated",
  "ContenthashUpdated",
  "ABIUpdated",
  "InterfaceUpdated",
  "NameUpdated",
  "DataUpdated",
  "Cleared"
)
const transferTopics = topics("TransferSingle", "TransferBatch")
const linkedTopic = topics("Linked")[0]
const newResolverTopic = topics("NewResolver")[0]

const word = (value: bigint): Hex => numberToHex(value, { size: 32 })

// ENSv2 token ids keep a version in their low 32 bits, which changes when the token regenerates.
const canonical = (id: bigint): bigint => id ^ (id & BigInt(0xffffffff))

const set = (addresses: ReadonlyArray<Address | null | undefined>): Array<Address> =>
  Arr.filter(Arr.map(addresses, nonZero), Predicate.isNotNull)

// Transfers index no token id, so a range this short is scanned for all of a contract's transfers, a longer one only for
// those to or from the current holder.
const everyTransferSpan = BigInt(5_000)

const transferQueries = (contract: Address, holder: Address | null, range: BlockRange): Array<LogQuery> => {
  if (range.toBlock - range.fromBlock <= everyTransferSpan) {
    return [{ address: [contract], topics: [transferTopics] }]
  }
  if (holder === null) return []

  const account = pad(holder, { size: 32 })

  return [
    { address: [contract], topics: [transferTopics, null, account] },
    { address: [contract], topics: [transferTopics, null, null, account] }
  ]
}

// Whether a transfer moves a token `isOurs` accepts; any other log passes. TransferSingle data is (id, value);
// TransferBatch data holds dynamic arrays, so every word is checked.
const movesOnly = (isOurs: (id: bigint) => boolean) => (log: Log): boolean =>
  !transferTopics.includes(log.topics[0] ?? "0x")
  || Arr.some(log.data.slice(2).match(/.{64}/g) ?? [], (part) => isOurs(BigInt(`0x${part}`)))

// ENSv1: the registry, the `.eth` registrar, its controllers and ENSv2's renewer, the NameWrapper and the DNS registrar.
const v1Queries = (scanner: Scanner, loaded: Loaded, range: BlockRange): Array<LogQuery> => {
  const v1 = scanner.reader.ens.deployment.v1?.contracts
  if (v1 === undefined) return []

  const { parts } = loaded.data
  const dot = parts.name.indexOf(".")
  const parent = namehash(dot === -1 ? "" : parts.name.slice(dot + 1))
  const renewer = scanner.reader.ens.deployment.v2?.migration.ethRenewerV1
  const registrars = parts.isEth2ld
    ? [
      {
        address: [v1.baseRegistrar],
        topics: [topics("NameRegistered", "NameRenewed", "NameMigrated"), parts.labelhash]
      },
      { address: [v1.baseRegistrar], topics: [topics("Transfer"), null, null, parts.labelhash] },
      {
        address: set([v1.ethRegistrarController, v1.wrappedEthRegistrarController]),
        topics: [topics("NameRegistered", "NameRenewed"), parts.labelhash]
      },
      // ENSv2's renewer of ENSv1 names keys its own event, with the payment, by the label's version-0 ENSv2 token id.
      ...(renewer === undefined
        ? []
        : [{ address: [renewer], topics: [topics("NameRenewed"), word(canonical(BigInt(parts.labelhash)))] }])
    ]
    : []

  return [
    { address: [v1.registry], topics: [topics("Transfer", "NewResolver"), parts.node] },
    { address: [v1.registry], topics: [topics("NewOwner"), parent, parts.labelhash] },
    {
      address: [v1.nameWrapper],
      topics: [topics("NameWrapped", "NameUnwrapped", "FusesSet", "ExpiryExtended"), parts.node]
    },
    ...transferQueries(v1.nameWrapper, nonZero(loaded.data.v1?.wrapper.owner), range),
    { address: [v1.dnsRegistrar], topics: [topics("Claim"), parts.node] },
    ...registrars
  ]
}

// ENSv1 logs, then the record events of every resolver the range shows the name had: each `NewResolver` in it, and
// the current ones. Records written to a resolver the name has since left, cleared or migrated away from stay in its
// history. A resolver set before the range and left within it is not known without the state at the range's start,
// which only archive nodes keep, so its records are missing.
const v1Logs = Effect.fnUntraced(function*(
  scanner: Scanner,
  loaded: Loaded,
  range: BlockRange
): Effect.fn.Return<Array<Log>, EnsforgeError.EnsforgeError> {
  const v1 = scanner.reader.ens.deployment.v1?.contracts
  if (v1 === undefined) return []

  const { parts } = loaded.data
  // The NameWrapper's token id is the node.
  const wrapperId = BigInt(parts.node)
  const logs = Arr.filter(
    yield* scanLogs(scanner, v1Queries(scanner, loaded, range), range),
    movesOnly((id) => id === wrapperId)
  )

  const changed = Arr.flatMap(
    logs,
    (log) =>
      log.topics[0] === newResolverTopic && isAddressEqual(log.address, v1.registry)
        ? [getAddress(slice(log.data, 12, 32))]
        : []
  )
  const resolvers = Arr.dedupeWith(
    set([...changed, loaded.data.v1?.resolver, loaded.state.resolver]),
    (a, b) => isAddressEqual(a, b)
  )
  const records = yield* scanLogs(
    scanner,
    [{ address: resolvers, topics: [nodeKeyedResolverEvents, parts.node] }],
    range
  )

  return [...logs, ...records]
})

// ENSv2 registry events are keyed by token id, which changes whenever the token regenerates, so the ids come first:
// from registrations, then `TokenRegenerated` until no new one appears. Resolver record events are keyed by record
// id, which comes from `Linked`.
const v2Logs = Effect.fnUntraced(function*(
  scanner: Scanner,
  loaded: Loaded,
  range: BlockRange
): Effect.fn.Return<Array<Log>, EnsforgeError.EnsforgeError> {
  const v2 = scanner.reader.ens.deployment.v2
  const registry = loaded.data.v2?.registry
  if (v2 === undefined || registry === undefined) return []

  const { data: { parts }, state } = loaded
  const scan = (queries: ReadonlyArray<LogQuery>) => scanLogs(scanner, queries, range)
  const resolver = set([state.resolver])

  const first = yield* scan([
    { address: [registry], topics: [topics("LabelRegistered", "LabelReserved"), null, parts.labelhash] },
    { address: resolver, topics: [topics("Linked"), null, parts.node] },
    { address: resolver, topics: [nodeKeyedResolverEvents, parts.node] },
    { address: set([state.subregistry]), topics: [topics("ParentUpdated", "RegistryCreated", "Upgraded")] }
  ])

  // The label's version-0 token id keys the entry an ENSv1 name is reserved under before it migrates.
  const ids = new Set<bigint>([BigInt(parts.labelhash), canonical(BigInt(parts.labelhash))])
  if (state.tokenId !== null) ids.add(state.tokenId)
  const recordIds = new Set<Hex>()
  for (const log of first) {
    const [topic0, topic1] = log.topics
    if (topic1 === undefined) continue
    if (isAddressEqual(log.address, registry)) ids.add(BigInt(topic1))
    if (topic0 === linkedTopic) recordIds.add(topic1)
  }

  // Regenerations form a chain of ids; the bound keeps a misbehaving registry from looping.
  const regenerated: Array<Log> = []
  for (let round = 0; round < 8; round += 1) {
    const before = ids.size
    const idTopics = Arr.map([...ids], word)
    const found = yield* scan([
      { address: [registry], topics: [topics("TokenRegenerated"), idTopics] },
      { address: [registry], topics: [topics("TokenRegenerated"), null, idTopics] }
    ])
    for (const log of found) {
      for (const topic of log.topics.slice(1)) if (topic !== undefined) ids.add(BigInt(topic))
    }
    regenerated.push(...found)
    if (ids.size === before) break
  }

  // The record id the resolver uses now, for record events whose `Linked` predates the range.
  const current = resolver[0] === undefined ? undefined : yield* readContractOrUndefined(scanner.reader, {
    address: resolver[0],
    abi: Abis.v2.permissionedResolver,
    functionName: "getRecordId",
    args: [parts.node]
  })
  if (current !== undefined && current !== BigInt(0)) recordIds.add(word(current))

  const idTopics = Arr.map([...ids], word)
  // The `.eth` and root registries are busy. Any other registry holds few names, so all its transfers are scanned.
  const busy = isAddressEqual(registry, v2.contracts.ethRegistry) || isAddressEqual(registry, v2.contracts.rootRegistry)
  const transfers = busy
    ? transferQueries(registry, state.owner, range)
    : [{ address: [registry], topics: [transferTopics] }]
  const second = yield* scan([
    {
      address: [registry],
      topics: [topics("LabelUnregistered", "ExpiryUpdated", "SubregistryUpdated", "ResolverUpdated"), idTopics]
    },
    ...(state.resource === null
      ? []
      : [{ address: [registry], topics: [topics("EACRolesChanged"), word(state.resource)] }]),
    ...(parts.isEth2ld
      ? [{
        address: [v2.contracts.ethRegistrar],
        topics: [topics("NameRegistered", "NameRenewed"), idTopics]
      }]
      : []),
    ...(recordIds.size === 0 ? [] : [{ address: resolver, topics: [recordKeyedRecordEvents, [...recordIds]] }]),
    ...transfers
  ])

  const canonicalIds = new Set(Arr.map([...ids], canonical))

  return [...first, ...regenerated, ...Arr.filter(second, movesOnly((id) => canonicalIds.has(canonical(id))))]
})

/**
 * Every ENS log about a name in `range`, across ENSv1 and ENSv2. `loaded` is the name as of the range's end: its
 * resolver and registries then.
 *
 * @internal
 */
export const nameLogs = (
  scanner: Scanner,
  loaded: Loaded,
  range: BlockRange
): Effect.Effect<Array<Log>, EnsforgeError.EnsforgeError> =>
  Effect.map(
    Effect.all([v1Logs(scanner, loaded, range), v2Logs(scanner, loaded, range)], {
      concurrency: "unbounded"
    }),
    ([v1, v2]) => inChainOrder([...v1, ...v2])
  )
