import * as Abis from "@ensforge/contracts/Abis"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Abi, type Address, decodeErrorResult, type Hex, isHex } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ChainError from "../../ChainError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import * as ResolverError from "../../ResolverError.ts"
import { requireMap, revertMap, type Where } from "./revertMap.ts"

/**
 * A contract revert, decoded by viem or still raw.
 *
 * @internal
 */
export interface Revert {
  readonly errorName?: string | undefined
  readonly args?: ReadonlyArray<unknown> | undefined
  readonly data?: Hex | undefined
}

// Resolution and migration wrap errors a few levels deep; the bound stops malicious nesting.
const maxDepth = 8

// NameWrapper-based contracts revert `Error("WrappedError::0x…")` (`WrappedErrorLib`).
const wrappedErrorPrefix = "WrappedError::"

// Decoding reads only the error's name and arguments; a plain `Abi` spares the type checker a union over every
// error ENS contracts declare.
const errorsAbi: Abi = Abis.shared.errors

// A resolver that rejects a signature (EIP-3668 `resolveWithProof`), directly or inside a resolution, rejects its
// gateway's signed answer, not anything the caller did.
const rejectedAnswer = (error: EnsforgeError.EnsforgeError, context: EnsforgeError.Context) =>
  AuthorizationError.isAuthorizationError(error)
    && (error.reason._tag === "SignatureInvalid" || error.reason._tag === "SignatureExpired")
    ? new GatewayError.GatewayError({
      reason: new GatewayError.GatewayResponseInvalid({
        detail: "the resolver rejected its gateway's signed answer",
        cause: error
      }),
      ...context
    })
    : error

/**
 * A decoded revert and the contract that raised it, kept beside the error it was translated into.
 *
 * @internal
 */
export interface Reverted extends Revert {
  readonly contract?: Address | undefined
}

// Beside the error, not on it: errors are public values, and a write explains its reverts from the raw data.
const reverts = new WeakMap<EnsforgeError.EnsforgeError, Reverted>()

/**
 * The revert an error was translated from, when it came from one: what a write's explainers read.
 *
 * @internal
 */
export const revertOf = (error: EnsforgeError.EnsforgeError): Reverted | undefined => reverts.get(error)

const decode = (revert: Revert): Revert => {
  if (revert.errorName !== undefined || revert.data === undefined) return revert

  const data = revert.data
  const decoded = Result.try(() => decodeErrorResult({ abi: errorsAbi, data }))

  // Data no ENS contract declares stays raw: `ContractReverted` keeps it for the caller to decode.
  return Result.isSuccess(decoded)
    ? { errorName: decoded.success.errorName, args: decoded.success.args, data }
    : revert
}

/**
 * Translates a contract revert into an ensforge error. `ResolverError(bytes)`, `ResolutionError(address,bytes)` and
 * `WrappedError::` messages are unwrapped, so the innermost error decides the family. The error remembers the
 * innermost revert (`revertOf`).
 *
 * @internal
 */
export const fromRevert = (
  revert: Revert,
  where: Where,
  context: EnsforgeError.Context,
  depth = 0
): EnsforgeError.EnsforgeError => {
  const decoded = decode(revert)
  const error = translate(decoded, where, context, depth)
  if (!reverts.has(error)) reverts.set(error, { ...decoded, contract: where.contract })

  return error
}

const translate = (
  decoded: Revert,
  where: Where,
  context: EnsforgeError.Context,
  depth: number
): EnsforgeError.EnsforgeError => {
  const { errorName, args = [], data } = decoded
  const inner = args[0]

  if (depth < maxDepth && errorName === "ResolverError" && isHex(inner)) {
    // A resolver that reverts without data does not implement the call: old resolvers lack newer profiles.
    if (inner === "0x") {
      return new ResolverError.ResolverError({
        reason: new ResolverError.ResolverProfileUnsupported({ cause: where.cause }),
        ...context
      })
    }

    return rejectedAnswer(fromRevert({ data: inner }, where, context, depth + 1), context)
  }

  if (depth < maxDepth && errorName === "ResolutionError" && isHex(args[1])) {
    return rejectedAnswer(fromRevert({ data: args[1] }, where, context, depth + 1), context)
  }

  if (depth < maxDepth && errorName === "Error" && Predicate.isString(inner)) {
    const wrapped = Str.slice(wrappedErrorPrefix.length)(inner)
    if (Str.startsWith(wrappedErrorPrefix)(inner) && isHex(wrapped) && wrapped.length % 2 === 0) {
      return fromRevert({ data: wrapped }, where, context, depth + 1)
    }

    // The message is the contract's own, so it may spell a key every object inherits, such as "constructor".
    const required = Option.getOrUndefined(Rec.get(requireMap, inner))
    if (required !== undefined) return required(args, where)(context)
  }

  const mapper = errorName === undefined ? undefined : Option.getOrUndefined(Rec.get(revertMap, errorName))
  if (mapper === undefined) {
    return new ChainError.ChainError({
      reason: new ChainError.ContractReverted({ errorName, args, data, cause: where.cause }),
      ...context
    })
  }

  const error = mapper(args, where)(context)

  // A resolver's answer, or a `resolve…` call: where CCIP-Read callbacks check signatures.
  return where.contractKind === "resolver" || Str.startsWith("resolve")(where.functionName ?? "")
    ? rejectedAnswer(error, context)
    : error
}
