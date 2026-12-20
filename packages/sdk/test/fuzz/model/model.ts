import { Fuses } from "@ensforge/contracts"
import { type Address, isAddressEqual } from "viem"

import { type Constants, v2Labels, type World } from "./world.ts"

/**
 * An ENSv2 `.eth` name: registered by the fuzzer, or migrated from ENSv1.
 *
 * @internal
 */
export interface V2Name {
  readonly owner: Address
  readonly expiry: bigint
  readonly resolver: Address | null
  /** The resolver the name started with, to set back after clearing it. */
  readonly ownResolver: Address | null
  /** The actors `ownResolver` lets set `url` on every name, as its roles say; `null` when it has no roles. */
  readonly urlWriters: ReadonlyArray<Address> | null
  /** The `url` text record on `ownResolver`. */
  readonly url: string | null
  /** The ETH address record on `ownResolver`. */
  readonly addr: Address | null
  /** Accounts other than the owner holding `setResolver` on the name. */
  readonly delegates: ReadonlyArray<Address>
  /** Holder of `sub.<name>`, when created and not removed. */
  readonly sub: Address | null
  /** Who deployed the name's subregistry: its roles stay with them when the name moves. */
  readonly subregistryAdmin: Address | null
}

/**
 * A seeded ENSv1 `.eth` name.
 *
 * @internal
 */
export interface V1Name {
  readonly wrapped: boolean
  /** Registry owner, or the NameWrapper token holder once wrapped. */
  readonly manager: Address
  /** Registrar token holder (the NameWrapper while wrapped). */
  readonly registrant: Address
  readonly expiry: bigint
  readonly resolver: Address | null
  readonly ownResolver: Address | null
  /** NameWrapper fuses, as the wrapper stores them. */
  readonly fuses: number
  readonly url: string | null
  readonly addr: Address | null
  readonly sub: Address | null
  /** When the name's ENSv2 reservation ends. */
  readonly reservation: bigint
  /** Moved to ENSv2: the name now lives in `Model.v2` under its label. */
  readonly migrated: boolean
}

/**
 * An address's reverse records on Ethereum. `eth` is the `addr.reverse` entry: `null` when its node has no resolver,
 * else the name it answers (possibly `""`). `fallback` is the `default.reverse` name (`""` when unset).
 *
 * @internal
 */
export interface Primary {
  readonly eth: string | null
  readonly fallback: string
}

/**
 * What the chain should hold, as the model predicts it.
 *
 * @internal
 */
export interface Model {
  readonly now: bigint
  readonly v2: Readonly<Record<string, V2Name | undefined>>
  readonly v1: Readonly<Record<string, V1Name>>
  /** Each actor's reverse records, by address. */
  readonly primary: Readonly<Record<Address, Primary>>
  /** ETH registry operators: `owner → operators`. */
  readonly operators: Readonly<Record<Address, ReadonlyArray<Address>>>
}

/**
 * @internal
 */
export type Status = "available" | "registered" | "grace" | "expired"

/**
 * The name Ethereum shows for an address (ENSIP-19): the `addr.reverse` entry when its node has a resolver, even an
 * empty name; otherwise the `default.reverse` name.
 *
 * @internal
 */
export const ethereumName = (primary: Primary): string => primary.eth ?? primary.fallback

/**
 * `Name.get`'s status of an ENSv2 `.eth` name: registered until its expiry, in grace until the grace period ends.
 *
 * @internal
 */
export const v2Status = (model: Model, constants: Constants, label: string): Status => {
  const entry = model.v2[label]
  if (entry === undefined) return "available"
  if (model.now < entry.expiry) return "registered"

  return model.now < entry.expiry + constants.gracePeriod ? "grace" : "expired"
}

/**
 * Whether a name in `status` can be registered again.
 *
 * @internal
 */
export const isFree = (status: Status): boolean => status === "available" || status === "expired"

/**
 * An ENSv1 `.eth` name's status: grace includes its last second (BaseRegistrar's `expires + GRACE_PERIOD >= now`).
 *
 * @internal
 */
export const v1Status = (model: Model, constants: Constants, name: string): Status => {
  const entry = model.v1[name]
  if (entry === undefined) return "available"
  if (model.now < entry.expiry) return "registered"

  return model.now <= entry.expiry + constants.v1GracePeriod ? "grace" : "expired"
}

/**
 * Whether an ENSv1 name still resolves: through its grace period too, and after the launch only while its ENSv2
 * reservation lasts, which can end before BaseRegistrar's grace does.
 *
 * @internal
 */
export const v1Resolves = (model: Model, constants: Constants, name: string): boolean => {
  const entry = model.v1[name]

  return entry !== undefined && model.now < entry.reservation && v1Status(model, constants, name) !== "expired"
}

/**
 * Whether the NameWrapper has `fuse` burned on a wrapped name.
 *
 * @internal
 */
export const burned = (entry: V1Name, fuse: keyof typeof Fuses.nameWrapper): boolean =>
  entry.wrapped && (entry.fuses & Fuses.nameWrapper[fuse]) !== 0

/**
 * Whether `actor` is an ETH registry operator of `owner`.
 *
 * @internal
 */
export const isOperator = (model: Model, owner: Address, actor: Address): boolean =>
  model.operators[owner]?.some((operator) => isAddressEqual(operator, actor)) ?? false

/**
 * Where a target name lives now: on ENSv1 (until migrated) or as an ENSv2 label.
 *
 * @internal
 */
export type Target =
  | { readonly protocol: "v1"; readonly name: string; readonly entry: V1Name }
  | { readonly protocol: "v2"; readonly name: string; readonly label: string }

/**
 * @internal
 */
export const targetOf = (model: Model, world: World, name: string): Target => {
  const entry = model.v1[name]

  return world.v1Names.includes(name) && entry !== undefined && !entry.migrated
    ? { protocol: "v1", name, entry }
    : { protocol: "v2", name, label: name.slice(0, name.indexOf(".")) }
}

/**
 * Every name commands can target: the ENSv2 labels as `.eth` names, then the ENSv1 names.
 *
 * @internal
 */
export const targetsOf = (world: World): ReadonlyArray<string> => [
  ...v2Labels.map((label) => `${label}.eth`),
  ...world.v1Names
]

/**
 * @internal
 */
export const withV2 = (model: Model, label: string, entry: V2Name | undefined): Model => ({
  ...model,
  v2: { ...model.v2, [label]: entry }
})

/**
 * @internal
 */
export const withV1 = (model: Model, name: string, entry: V1Name): Model => ({
  ...model,
  v1: { ...model.v1, [name]: entry }
})

/**
 * The `index`th of `items`, modulo their count, so any generated index names a live entity. The lists are never
 * empty.
 *
 * @internal
 */
export const pick = <A>(items: ReadonlyArray<A>, index: number): A => items[index % items.length]!

/**
 * Whether two addresses, either possibly missing, are the same.
 *
 * @internal
 */
export const sameAddress = (left: Address | null, right: Address | null): boolean =>
  left === null || right === null ? left === right : isAddressEqual(left, right)
