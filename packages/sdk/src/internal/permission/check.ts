import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import type { Address } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import { load, type Loaded } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import type { Reader } from "../rpc/reader.ts"
import { type Check, evaluate, type Operation } from "./evaluate.ts"
import { readFacts, type ResolverTarget } from "./facts.ts"

/**
 * Checks several operations for one account on a loaded name, sharing one round of reads. Records are checked on
 * `resolver` when given, else on the name's own resolver.
 *
 * @internal
 */
export const checkLoaded = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  account: Address,
  operations: ReadonlyArray<Operation>,
  resolver?: ResolverTarget | undefined
): Effect.fn.Return<ReadonlyArray<Check>, EnsforgeError.EnsforgeError> {
  const facts = yield* readFacts(reader, loaded, account, operations, resolver)

  return Arr.map(operations, (operation) => evaluate(facts, operation))
})

/**
 * Who sets an unwrapped name's manager, as `Name.setManager` does it: a `.eth` second-level name's registrant reclaims
 * it for the new manager, unless only the registry owner may act, who then hands the record on (`setOwner`). The answer
 * is the check of the path taken.
 *
 * @internal
 */
export const managerCheck = (
  registrant: Address | null,
  reclaim: Check | undefined,
  setManager: Check | undefined
): { readonly byRegistrant: boolean; readonly check: Check | undefined } => {
  const byRegistrant = registrant !== null &&
    (reclaim === undefined || reclaim._tag === "Allowed" || setManager?._tag !== "Allowed")

  return { byRegistrant, check: byRegistrant ? reclaim : setManager }
}

/**
 * The `AuthorizationError` of the first denied check, or none when the engine finds no authorization problem: the
 * failure, if any, has another cause.
 *
 * @internal
 */
export const explainDenied = (
  checks: ReadonlyArray<Check>,
  context: EnsforgeError.Context
): Option.Option<AuthorizationError.AuthorizationError> =>
  Option.flatMap(Arr.findFirst(checks, (check) => check._tag === "Denied"), (check) =>
    check._tag === "Denied"
      ? Option.some(
        new AuthorizationError.AuthorizationError({ reason: check.reason, ...context, contract: check.contract })
      )
      : Option.none())

/**
 * Refuses before signing: fails with the `AuthorizationError` of the first operation the account may not perform.
 * Operations the engine cannot judge pass, for the write's own checks and the simulation.
 *
 * @internal
 */
export const authorize = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  account: Address,
  operations: ReadonlyArray<Operation>,
  resolver?: ResolverTarget | undefined
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const checks = yield* checkLoaded(reader, loaded, account, operations, resolver)
  const denied = explainDenied(checks, { ...reader.context, account })
  if (Option.isSome(denied)) return yield* denied.value
})

// Writes are simulated in the block after the latest one: a name expiring within this many seconds of the latest
// block may already be expired there (12 s blocks on Ethereum).
const nextBlockWindow = BigInt(60)

/**
 * Explains a revert the contract gave no reason for, with the name read again: `NameError` (`NameExpired`) when the
 * name expires before the next block, else the `AuthorizationError` of the first operation the account may not
 * perform. None when neither applies, so the next explainer runs.
 *
 * @internal
 */
export const explainFor = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts,
  account: Address,
  operations: ReadonlyArray<Operation>,
  resolver?: ResolverTarget | undefined
): Effect.fn.Return<
  Option.Option<AuthorizationError.AuthorizationError | NameError.NameError>,
  EnsforgeError.EnsforgeError
> {
  const loaded = yield* load(reader, parts)
  const { expiry } = loaded.state
  const now = loaded.data.now
  if (expiry !== null && expiry > now && expiry - now <= nextBlockWindow) {
    return Option.some(
      new NameError.NameError({
        reason: new NameError.NameExpired({ expiry, detail: "it expires before the transaction can be mined" }),
        ...reader.context,
        account
      })
    )
  }

  const checks = yield* checkLoaded(reader, loaded, account, operations, resolver)

  return explainDenied(checks, { ...reader.context, account })
})
