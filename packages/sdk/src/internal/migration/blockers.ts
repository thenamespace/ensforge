import type { Address } from "viem"

import type * as Migration from "../../Migration.ts"
import type * as Name from "../../Name.ts"
import { sameAddress } from "../address.ts"
import type { NameData } from "../name/read.ts"
import { has } from "../wrapper/fuses.ts"

/**
 * What the blocker rules read about one ENSv1 name, gathered by `inspectMigration`.
 *
 * @internal
 */
export interface Facts {
  readonly route: Migration.Route | null
  /** Only the first label's hash is known. */
  readonly encodedLabel: boolean
  /** The ENSv1 status. */
  readonly status: Name.Status
  readonly fuses: number
  readonly wrapperOutOfSync: boolean
  /** Whether the account may move the token: `undefined` when no account is known. */
  readonly authorized: boolean | undefined
  /** The token's approved address. */
  readonly approved: Address | null
  /** A locked child's parent: on ENSv2 in the WrapperRegistry its migration created, in another registry, or not. */
  readonly parent: "certified" | "uncertified" | "missing" | undefined
  /** ENSv2 holds a reservation for the name. */
  readonly reserved: boolean
  /** ETHRenewerV1 can still renew the name, which revives a lapsed reservation (M24). */
  readonly renewable: boolean
  /** `cannotSetResolver` keeps a resolver nobody could edit any more, and the caller did not ask to keep it. */
  readonly lockedResolver: boolean
}

/**
 * Every reason the name cannot migrate now, in the order `Migration.Blocker` lists them.
 *
 * @internal
 */
export const blockersOf = (facts: Facts): ReadonlyArray<Migration.Blocker> => {
  const expired = facts.status === "grace" || facts.status === "expired"
  const locatedParent = facts.route === "locked-child" ? facts.parent : undefined
  const reservationNeeded = facts.route !== null && facts.route !== "locked-child"
  const rules: ReadonlyArray<readonly [Migration.Blocker, boolean]> = [
    ["expired", expired],
    // Late in grace the reservation has lapsed, but the renewal through ETHRenewerV1 revives it (M24).
    ["not-reserved", reservationNeeded && !facts.reserved && !(expired && facts.renewable)],
    ["not-owner", facts.authorized === false],
    ["cannot-transfer", has(facts.fuses, "cannotTransfer")],
    ["frozen-approval", has(facts.fuses, "cannotApprove") && facts.approved !== null],
    ["parent-not-migrated", locatedParent === "missing"],
    ["unlocked-child", facts.route === null],
    ["locked-resolver", facts.lockedResolver],
    ["unknown-label", facts.encodedLabel],
    ["uncertified-parent-registry", locatedParent === "uncertified"],
    ["wrapper-out-of-sync", facts.wrapperOutOfSync]
  ]

  return rules.flatMap(([blocker, applies]) => applies ? [blocker] : [])
}

/**
 * M25: a wrapped `.eth` name renewed on the BaseRegistrar without the NameWrapper being told, whose token the
 * NameWrapper no longer moves. `NameWrapper._beforeTransfer` treats a `.eth` name as expired from its old NameWrapper
 * expiry minus the grace period, while `getData` still reports its owner until that expiry itself, and no owner or
 * fuses after it. `Wrapper.sync` fixes it.
 *
 * @internal
 */
export const isWrapperOutOfSync = (data: NameData, nameWrapper: Address): boolean => {
  const { v1, now } = data
  const registrar = v1?.registrar
  if (!data.parts.isEth2ld || v1 === undefined || registrar === undefined) return false

  return v1.wrapper.expiry - registrar.gracePeriod < now
    && registrar.expiry > now
    && v1.wrapper.expiry < registrar.expiry + registrar.gracePeriod
    && sameAddress(registrar.registrant, nameWrapper)
    && sameAddress(v1.registryOwner, nameWrapper)
}
