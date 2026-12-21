/**
 * `.eth` registration and renewal: availability, prices and the registrar's parameters, and the writes that commit,
 * register and renew names.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../EnsforgeError.ts"
import { getPrice as getPriceEffect } from "../internal/registration/price.ts"
import * as reads from "../internal/registration/reads.ts"
import { getRenewalPrice as getRenewalPriceEffect } from "../internal/registration/renewal.ts"
import * as Root from "../Registration.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * An ERC-20 to pay with; see `Registration.PaymentToken` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type PaymentToken = Root.PaymentToken

/**
 * An ERC-20's metadata.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type TokenInfo = Root.TokenInfo

/**
 * The contract that renews a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RenewalRoute = Root.RenewalRoute

/**
 * The price of registering a name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Price = Root.Price

/**
 * The price of renewing names, name by name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RenewalPrice = Root.RenewalPrice

/**
 * The registrar's parameters and accepted payment tokens.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Parameters = Root.Parameters

/**
 * Where a commitment is.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type CommitmentStatus = Root.CommitmentStatus

/**
 * Options of `Registration.register` and `Registration.commit`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RegisterOptions = Root.RegisterOptions

/**
 * How long a renewal lasts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RenewalLength = Root.RenewalLength

/**
 * Whether a `.eth` name can be registered now; see `Registration.isAvailable` in the Promise API.
 *
 * **Example** (Checking a name)
 *
 * ```ts
 * import { Registration } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   return yield* Registration.isAvailable({ name: "alice.eth" })
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const isAvailable = (
  options: Root.isAvailable.Parameters
): Effect.Effect<boolean, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.isAvailable(ens, options))

/**
 * The price of registering a `.eth` name; see `Registration.getPrice` in the Promise API.
 *
 * **Example** (A year in DAI)
 *
 * ```ts
 * import { Registration } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   const { total } = yield* Registration.getPrice({
 *     name: "alice.eth",
 *     duration: Registration.years(1),
 *     paymentToken: "dai"
 *   })
 *   return total
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPrice = (
  options: Root.getPrice.Parameters
): Effect.Effect<Price, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => getPriceEffect(ens, options))

/**
 * The price of renewing names; see `Registration.getRenewalPrice` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRenewalPrice = (
  options: Root.getRenewalPrice.Parameters
): Effect.Effect<RenewalPrice, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => getRenewalPriceEffect(ens, options))

/**
 * The registrar's parameters; see `Registration.getParameters` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getParameters = (
  options?: Root.getParameters.Parameters
): Effect.Effect<Parameters, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getParameters(ens, options ?? {}))

/**
 * Where a commitment is; see `Registration.getCommitmentStatus` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getCommitmentStatus = (
  options: Root.getCommitmentStatus.Parameters
): Effect.Effect<CommitmentStatus, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getCommitmentStatus(ens, options))

/**
 * Commits to registering names; see `Registration.commit` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * **Example** (Commit now, register later)
 *
 * ```ts
 * import { Registration, Write } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const options = { names: "alice.eth", duration: Registration.years(1) }
 * const program = Effect.gen(function*() {
 *   const { value } = yield* Write.send(Registration.commit(options))
 *   // Later, possibly in another session:
 *   yield* Write.send(Registration.register({ ...options, secret: value.secret }))
 * })
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const commit: typeof Root.commit = Root.commit

/**
 * Registers `.eth` names; see `Registration.register` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * **Example** (Registering with records and a primary name)
 *
 * ```ts
 * import { Registration, Write } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   const { value } = yield* Write.send(Registration.register({
 *     names: "alice.eth",
 *     duration: Registration.years(1),
 *     records: { texts: { url: "https://alice.dev" } },
 *     primaryName: true
 *   }))
 *   return value.names
 * })
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const register: typeof Root.register = Root.register

/**
 * Renews `.eth` names; see `Registration.renew` in the Promise API. The same write as there: send it with
 * `Write.send`.
 *
 * **Example** (Renewing a name in grace)
 *
 * ```ts
 * import { Registration, Write } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Write.send(Registration.renew({ names: "alice.eth", duration: Registration.years(1) }))
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const renew: typeof Root.renew = Root.renew

/**
 * `n` days, in seconds; see `Registration.days` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const days: typeof Root.days = Root.days

/**
 * `n` years of 365 days, in seconds; see `Registration.years` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const years: typeof Root.years = Root.years

/**
 * The commitment ETHRegistrar stores for a registration; see `Registration.makeCommitment` in the Promise API.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const makeCommitment: typeof Root.makeCommitment = Root.makeCommitment

/**
 * `Registration.makeCommitment`, throwing its `InputError`.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const makeCommitmentUnsafe: typeof Root.makeCommitmentUnsafe = Root.makeCommitmentUnsafe
