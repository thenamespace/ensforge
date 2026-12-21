import * as Arr from "effect/Array"
import * as Equal from "effect/Equal"
import type { Address } from "viem"

import type * as Name from "../../Name.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import type * as Wrapper from "../../Wrapper.ts"
import type { Selection } from "./events.ts"

/**
 * What the preview reads of one name, before or after the plan.
 *
 * @internal
 */
export interface Snapshot {
  readonly state: Name.State
  /** Burned fuses; `null` when the name is not wrapped. */
  readonly fuses: ReadonlyArray<Wrapper.Fuse> | null
  /** The selected records, as `Records.get` reads them; `null` when none are selected. */
  readonly records: Records.Records | null
}

const stateFields = [
  "status",
  "owner",
  "manager",
  "registrant",
  "resolver",
  "subregistry",
  "expiry",
  "wrapped",
  "migrated"
] as const

type Keyed = Readonly<Record<string, unknown>>

const recordsOf = (records: Records.Records | null): Keyed => (records ?? {}) as Keyed

const entry = (records: Records.Records | null, group: string, key: string): unknown => {
  const values = recordsOf(records)[group] as Keyed | undefined

  return values?.[key] ?? null
}

/**
 * The changes of one name between two snapshots, in the order of `Plan.Change`'s fields: its state, fuses, then
 * records. Equal values drop out.
 *
 * @internal
 */
export const nameChanges = (
  name: string,
  selection: Selection,
  before: Snapshot,
  after: Snapshot
): Array<Plan.Change> => {
  // Each candidate is built from the same field and identifiers on both sides; the union keeps them apart by `field`.
  const candidates: Array<Record<string, unknown> & { readonly before: unknown; readonly after: unknown }> = [
    ...stateFields.map((field) => ({ field, name, before: before.state[field], after: after.state[field] })),
    ...(before.fuses === null && after.fuses === null
      ? []
      : [{ field: "fuses", name, before: before.fuses ?? [], after: after.fuses ?? [] }]),
    ...selection.texts.map((key) => ({
      field: "text",
      name,
      key,
      before: entry(before.records, "texts", key),
      after: entry(after.records, "texts", key)
    })),
    ...selection.addresses.map((coinType) => ({
      field: "address",
      name,
      coinType,
      before: entry(before.records, "addresses", `${coinType}`),
      after: entry(after.records, "addresses", `${coinType}`)
    })),
    ...(["contentHash", "abi", "pubkey", "nameRecord"] as const).filter((field) => selection[field]).map((field) => ({
      field,
      name,
      before: recordsOf(before.records)[field] ?? null,
      after: recordsOf(after.records)[field] ?? null
    })),
    ...selection.interfaces.map((interfaceId) => ({
      field: "interface",
      name,
      interfaceId,
      before: entry(before.records, "interfaces", interfaceId),
      after: entry(after.records, "interfaces", interfaceId)
    })),
    ...selection.data.map((key) => ({
      field: "data",
      name,
      key,
      before: entry(before.records, "data", key),
      after: entry(after.records, "data", key)
    }))
  ]

  return Arr.filter(candidates, (change) => !Equal.equals(change.before, change.after)) as Array<Plan.Change>
}

/**
 * The change of an address's primary name, when it changes.
 *
 * @internal
 */
export const primaryNameChange = (
  address: Address,
  before: string | null,
  after: string | null
): ReadonlyArray<Plan.Change> => before === after ? [] : [{ field: "primaryName", address, before, after }]
