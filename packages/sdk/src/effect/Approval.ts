/**
 * Approvals: operators approved for all of an owner's names, the address approved for one name's token, and resolver
 * delegates. The same writes as the Promise API: send them with `Write.send`.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import * as Root from "../Approval.ts"
import type * as EnsforgeError from "../EnsforgeError.ts"
import * as reads from "../internal/approval/reads.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * A contract operators are approved on; see `Approval.Contract` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Contract = Root.Contract

/**
 * The contract of an operator read or write; see `Approval.OperatorContract` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type OperatorContract = Root.OperatorContract

/**
 * What the approval writes fail with before signing; see `Approval.ErrorType` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ErrorType = Root.ErrorType

/**
 * Whether an operator may act for everything an owner holds on a contract; see `Approval.getOperator` in the Promise
 * API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getOperator = (
  options: Root.getOperator.Parameters
): Effect.Effect<boolean, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getOperator(ens, options))

/**
 * The address approved for one name's token, or `null`; see `Approval.getToken` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getToken = (
  options: Root.getToken.Parameters
): Effect.Effect<Address | null, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getToken(ens, options))

/**
 * Whether an account is a delegate of a name on its resolver; see `Approval.getDelegate` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getDelegate = (
  options: Root.getDelegate.Parameters
): Effect.Effect<boolean, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => reads.getDelegate(ens, options))

/**
 * Approves or revokes an operator for everything the signer holds on a contract; see `Approval.setOperator` in the
 * Promise API. The same write as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setOperator: typeof Root.setOperator = Root.setOperator

/**
 * Approves an address for one name's token, or clears it; see `Approval.setToken` in the Promise API. The same write
 * as there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setToken: typeof Root.setToken = Root.setToken

/**
 * Approves or revokes a resolver delegate of a name; see `Approval.setDelegate` in the Promise API. The same write as
 * there: send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setDelegate: typeof Root.setDelegate = Root.setDelegate
