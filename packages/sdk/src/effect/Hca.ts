/**
 * Hidden contract accounts (HCAs): the smart account ENS gives each owner. Read and verify an account, send any write
 * as it with `Hca.route`, and deploy, upgrade and fund it. Reads are Effects that read the `Ensforge` service.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as Root from "../Hca.ts"
import * as reads from "../internal/hca/reads.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A check an existing HCA fails; see `Hca.Problem` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Problem = Root.Problem

/**
 * An HCA, deployed or predicted, and what its checks found; see `Hca.Account` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export const Account: typeof Root.Account = Root.Account

/**
 * An HCA, deployed or predicted, and what its checks found.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Account = Root.Account

/**
 * Reads an HCA: its owner, implementation, session nonce, and the problems its checks find.
 *
 * **Example** (Reading the signer's HCA)
 *
 * ```ts
 * import { Hca } from "@ensforge/sdk/effect"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function*() {
 *   const account = yield* Hca.get()
 *   return account.problems
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const get = (
  options: Root.get.Parameters = {}
): Effect.Effect<Root.Account, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => Effect.map(reads.get(ens, options), (fields) => new Root.Account(fields)))

/**
 * Reads an HCA, and fails with `HcaError` (`HcaNotVerified`) when its checks find a problem.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const verify = (
  options: Root.get.Parameters = {}
): Effect.Effect<Root.Account, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => Effect.map(reads.verify(ens, options), (fields) => new Root.Account(fields)))

/**
 * The address of an owner's HCA, deployed or not, from the HCA factory's own VerifiableFactory.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const predictAddress = (
  options: Root.predictAddress.Parameters = {}
): Effect.Effect<Address, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.predictAddress(ens, options))

/**
 * The HCA's ERC-4337 deposit on the EntryPoint, in wei.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getDeposit = (
  options: Root.get.Parameters = {}
): Effect.Effect<bigint, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getDeposit(ens, options))

/**
 * Whether an HCA can upgrade to an implementation, as `Hca.upgrade` checks it.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getUpgrade = (
  options: Root.getUpgrade.Parameters
): Effect.Effect<Root.getUpgrade.Value, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getUpgrade(ens, options))

/**
 * A route that sends a write's calls as the signer's HCA; see `Hca.route` in the Promise API.
 *
 * @stability stable
 * @category routes
 * @since 1.3.0
 */
export const route: typeof Root.route = Root.route

/**
 * Makes arbitrary calls from the HCA, in order and atomically; see `Hca.execute` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const execute: typeof Root.execute = Root.execute

/**
 * Deploys the signer's HCA; see `Hca.deploy` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const deploy: typeof Root.deploy = Root.deploy

/**
 * Upgrades the signer's HCA; see `Hca.upgrade` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const upgrade: typeof Root.upgrade = Root.upgrade

/**
 * Adds to an HCA's EntryPoint deposit; see `Hca.addDeposit` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const addDeposit: typeof Root.addDeposit = Root.addDeposit

/**
 * Withdraws from the signer's HCA deposit; see `Hca.withdrawDeposit` in the Promise API.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const withdrawDeposit: typeof Root.withdrawDeposit = Root.withdrawDeposit
