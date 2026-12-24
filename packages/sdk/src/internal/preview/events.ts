import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"
import { type Address, type Hex, isAddress, isHex } from "viem"

import type * as Event from "../../Event.ts"
import type * as Records from "../../Records.ts"

/**
 * What a simulated plan's ENS events say it changes, beyond the names it touches.
 *
 * @internal
 */
export interface Footprint {
  /** Names the events spell, such as a registration's. */
  readonly names: ReadonlyArray<string>
  /** Addresses whose primary name an event records. */
  readonly addresses: ReadonlyArray<Address>
  /** The records each event changed, by the node it names, or under `null` for ENSv2 events keyed by record id. */
  readonly records: ReadonlyMap<Hex | null, Selection>
  /**
   * Nodes whose records were all cleared, by a resolver's `VersionChanged` or by linking the name to record set 0 on
   * ENSv2, and `null` for an ENSv2 resolver's `Cleared`.
   */
  readonly cleared: ReadonlyArray<Hex | null>
  /** Role changes, each an account's roles on one resource of one contract, first before and last after. */
  readonly roles: ReadonlyArray<RoleChange>
}

/**
 * The records of a name an event changed, as `Records.get` selects them.
 *
 * @internal
 */
export interface Selection {
  readonly texts: ReadonlyArray<string>
  readonly addresses: ReadonlyArray<bigint>
  readonly contentHash: boolean
  readonly abi: boolean
  readonly pubkey: boolean
  readonly nameRecord: boolean
  readonly interfaces: ReadonlyArray<Hex>
  readonly data: ReadonlyArray<string>
}

/**
 * An account's roles on one EAC resource, before and after the plan.
 *
 * @internal
 */
export interface RoleChange {
  readonly contract: Address
  readonly resource: bigint
  readonly account: Address
  readonly before: bigint
  readonly after: bigint
}

const empty: Selection = {
  texts: [],
  addresses: [],
  contentHash: false,
  abi: false,
  pubkey: false,
  nameRecord: false,
  interfaces: [],
  data: []
}

const string = (args: Event.Event["args"], key: string): ReadonlyArray<string> => {
  const value = args[key]

  return Predicate.isString(value) ? [value] : []
}

const bigint = (args: Event.Event["args"], key: string): ReadonlyArray<bigint> => {
  const value = args[key]

  return Predicate.isBigInt(value) ? [value] : []
}

const hex = (args: Event.Event["args"], key: string): ReadonlyArray<Hex> => {
  const value = args[key]

  return isHex(value) ? [value] : []
}

// What one record event adds to its name's selection: ENSv1 resolvers' events and ENSv2's PermissionedResolver's.
const added = (event: Event.Event): Partial<Selection> | undefined => {
  switch (event.event) {
    case "TextChanged":
    case "TextUpdated":
      return { texts: string(event.args, "key") }
    case "AddrChanged":
      return { addresses: [BigInt(60)] }
    case "AddressChanged":
    case "AddressUpdated":
      return { addresses: bigint(event.args, "coinType") }
    case "ContenthashChanged":
    case "ContentChanged":
    case "ContenthashUpdated":
      return { contentHash: true }
    case "ABIChanged":
    case "ABIUpdated":
      return { abi: true }
    case "PubkeyChanged":
      return { pubkey: true }
    case "NameChanged":
    case "NameUpdated":
      return { nameRecord: true }
    case "InterfaceChanged":
      return { interfaces: hex(event.args, "interfaceID") }
    case "InterfaceUpdated":
      return { interfaces: hex(event.args, "interfaceId") }
    case "DataChanged":
    case "DataUpdated":
      return { data: string(event.args, "key") }
    default:
      return undefined
  }
}

/**
 * Both selections' records together.
 *
 * @internal
 */
export const union = (self: Selection, that: Partial<Selection>): Selection => ({
  texts: Arr.dedupe([...self.texts, ...that.texts ?? []]),
  addresses: Arr.dedupe([...self.addresses, ...that.addresses ?? []]),
  contentHash: self.contentHash || that.contentHash === true,
  abi: self.abi || that.abi === true,
  pubkey: self.pubkey || that.pubkey === true,
  nameRecord: self.nameRecord || that.nameRecord === true,
  interfaces: Arr.dedupe([...self.interfaces, ...that.interfaces ?? []]),
  data: Arr.dedupe([...self.data, ...that.data ?? []])
})

/**
 * Whether a selection reads nothing.
 *
 * @internal
 */
export const isEmpty = (selection: Selection): boolean =>
  selection.texts.length === 0 && selection.addresses.length === 0 && !selection.contentHash && !selection.abi &&
  !selection.pubkey && !selection.nameRecord && selection.interfaces.length === 0 && selection.data.length === 0

/**
 * The footprint of a simulated plan's events, in their order.
 *
 * @internal
 */
export const footprint = (events: ReadonlyArray<Event.Event>): Footprint => {
  const records = new Map<Hex | null, Selection>()
  const cleared: Array<Hex | null> = []
  const roles = new Map<string, RoleChange>()
  const addresses: Array<Address> = []

  for (const event of events) {
    const selection = added(event)
    if (selection !== undefined) records.set(event.node, union(records.get(event.node) ?? empty, selection))
    if (
      event.event === "VersionChanged" || event.event === "Cleared"
      || (event.event === "Linked" && event.args["recordId"] === BigInt(0))
    ) cleared.push(event.node)

    const addr = event.args["addr"]
    if (event.type === "primary_name" && Predicate.isString(addr) && isAddress(addr)) addresses.push(addr)

    const { account, newRoleBitmap, oldRoleBitmap, resource } = event.args
    if (
      event.event === "EACRolesChanged" && Predicate.isBigInt(resource) && Predicate.isString(account) &&
      isAddress(account) && Predicate.isBigInt(oldRoleBitmap) && Predicate.isBigInt(newRoleBitmap)
    ) {
      const key = `${event.contract}:${resource}:${account}`.toLowerCase()
      const before = roles.get(key)?.before ?? oldRoleBitmap
      roles.set(key, { contract: event.contract, resource, account, before, after: newRoleBitmap })
    }
  }

  return {
    names: Arr.dedupe(Arr.filter(Arr.map(events, (event) => event.name), Predicate.isString)),
    addresses: Arr.dedupe(addresses),
    records,
    cleared: Arr.dedupe(cleared),
    roles: Arr.filter([...roles.values()], (change) => change.before !== change.after)
  }
}

/**
 * The records to compare for a name with node `node`: those its own events changed, and those of events keyed by an
 * ENSv2 record id, which name no node. A record that did not change compares equal and drops out.
 *
 * @internal
 */
export const selectionOf = (footprint: Footprint, node: Hex): Selection =>
  union(footprint.records.get(node) ?? empty, footprint.records.get(null) ?? {})

/**
 * The selection as `Records.get` takes it.
 *
 * @internal
 */
export const toRecordsSelection = (selection: Selection): Records.Selection => ({
  ...(selection.texts.length === 0 ? {} : { texts: selection.texts }),
  ...(selection.addresses.length === 0 ? {} : { addresses: selection.addresses }),
  ...(selection.contentHash ? { contentHash: true } : {}),
  ...(selection.abi ? { abi: true } : {}),
  ...(selection.pubkey ? { pubkey: true } : {}),
  ...(selection.nameRecord ? { nameRecord: true } : {}),
  ...(selection.interfaces.length === 0 ? {} : { interfaces: selection.interfaces }),
  ...(selection.data.length === 0 ? {} : { data: selection.data })
})
