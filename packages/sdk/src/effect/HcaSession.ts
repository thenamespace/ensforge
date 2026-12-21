/**
 * HCA sessions: the owner approves a session key once, and the key then sends executions of the HCA within a fixed
 * policy, without further prompts. Reads and signing are Effects that read the `Ensforge` service.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import type * as Result from "effect/Result"

import type * as EnsforgeError from "../EnsforgeError.ts"
import * as Root from "../HcaSession.ts"
import type * as InputError from "../InputError.ts"
import { authorize as authorizeSession } from "../internal/hca/session/authorize.ts"
import { checkSessionCalls } from "../internal/hca/session/checkCalls.ts"
import * as status from "../internal/hca/session/status.ts"
import { Ensforge } from "./Ensforge.ts"

/**
 * The EIP-712 domain a session approval is signed under; see `HcaSession.SigningDomain` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SigningDomain = Root.SigningDomain

/**
 * The limits a session approval binds; see `HcaSession.Terms` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export const Terms: typeof Root.Terms = Root.Terms

/**
 * The limits a session approval binds.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Terms = Root.Terms

/**
 * A session the HCA owner approved; see `HcaSession.Session` in the Promise API.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export const Session: typeof Root.Session = Root.Session

/**
 * A session the HCA owner approved.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Session = Root.Session

/**
 * Writes a session as JSON; see `HcaSession.toJson` in the Promise API.
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const toJson: (session: Root.Session) => string = Root.toJson

/**
 * Reads a session `HcaSession.toJson` wrote, failing with `InputError` (`InvalidArgument`) when the text is not one.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJson: (text: string) => Result.Result<Root.Session, InputError.InputError> = Root.fromJson

/**
 * Reads a session `HcaSession.toJson` wrote, throwing when the text is not one.
 *
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJsonUnsafe: (text: string) => Root.Session = Root.fromJsonUnsafe

/**
 * The owner approves a session key for their HCA; see `HcaSession.authorize` in the Promise API.
 *
 * @stability stable
 * @category signing
 * @since 1.3.0
 */
export const authorize = (
  options: Root.authorize.Options
): Effect.Effect<Root.Session, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => Effect.map(authorizeSession(ens, options), (fields) => new Root.Session(fields)))

/**
 * Reads whether a stored session can still be used; see `HcaSession.getStatus` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (
  options: Root.getStatus.Parameters
): Effect.Effect<Root.getStatus.Value, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.flatMap(Ensforge, (ens) => status.getStatus(ens, options.session))

/**
 * Checks calls against the session policy; see `HcaSession.checkCalls` in the Promise API.
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const checkCalls = (
  options: Root.checkCalls.Parameters
): Effect.Effect<void, EnsforgeError.EnsforgeError, Ensforge> =>
  Effect.withSpan(
    Effect.flatMap(Ensforge, (ens) => Effect.fromResult(checkSessionCalls(ens, options.session, options.calls))),
    "HcaSession.checkCalls"
  )

/**
 * Revokes every session of the signer's HCA; see `HcaSession.revokeAll` in the Promise API. The same write as there:
 * send it with `Write.send`.
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revokeAll: typeof Root.revokeAll = Root.revokeAll
