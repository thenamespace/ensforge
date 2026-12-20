import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, type Hex, isAddress, isAddressEqual, isHex, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Registration from "../../Registration.ts"
import * as WalletError from "../../WalletError.ts"
import { requireAddress } from "../address.ts"
import type { PlanContext } from "../write/write.ts"

/**
 * Which resolver the names get: the sender's shared one, a new one per name, an existing one, or none.
 *
 * @internal
 */
export type ResolverChoice = "owned" | "new" | Address | null

/**
 * A registration's options once checked, before any read.
 *
 * @internal
 */
export interface RegistrationInput {
  readonly owner: Address
  readonly subregistry: Address
  readonly resolver: ResolverChoice
  readonly records: Registration.RegisterOptions["records"]
}

const invalid = (argument: string, input: unknown, detail: string, context: EnsforgeError.Context) =>
  Result.fail(
    new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, input, detail }), ...context })
  )

/**
 * A 32-byte secret, or `InvalidArgument`.
 *
 * @internal
 */
export const requireSecret = (
  secret: unknown,
  context: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> =>
  typeof secret === "string" && isHex(secret, { strict: true }) && secret.length === 66
    ? Result.succeed(secret)
    : invalid("secret", secret, "a secret is 32 bytes of hex", context)

/**
 * Checks the options of a registration that need no read: addresses, the resolver choice, and the rules records and
 * a primary name follow. Records on a resolver ensforge deploys point the names at their owner unless they set the
 * ETH address themselves.
 *
 * @internal
 */
export const registrationInput = (
  options: Registration.RegisterOptions,
  signer: Address,
  names: number,
  context: EnsforgeError.Context
): Result.Result<RegistrationInput, InputError.InputError> =>
  Result.gen(function*() {
    const owner = options.owner === undefined ? signer : yield* requireAddress(options.owner, "owner", context)
    // The registrar refuses the zero owner only at `register`, after the commitment was paid for.
    if (isAddressEqual(owner, zeroAddress)) {
      return yield* Result.fail(
        new InputError.InputError({
          reason: new InputError.InvalidAddress({ input: owner, detail: "a name cannot be registered to nobody" }),
          ...context
        })
      )
    }

    const subregistry = options.subregistry === undefined
      ? zeroAddress
      : yield* requireAddress(options.subregistry, "subregistry", context)
    // One shared resolver per wallet, as the ENS app keeps; a name for someone else gets its own (L3).
    const resolver: ResolverChoice = options.resolver === undefined
      ? isAddressEqual(owner, signer) ? "owned" : "new"
      : options.resolver === null || options.resolver === "owned" || options.resolver === "new"
      ? options.resolver
      : yield* requireAddress(options.resolver, "resolver", context)
    // The shared resolver belongs to the account that deploys it, which writes the records it holds.
    if (resolver === "owned" && !isAddressEqual(owner, signer)) {
      return yield* invalid("resolver", "owned", "the shared resolver is only for names the signer owns", context)
    }
    if (resolver === null && (options.records !== undefined || options.primaryName === true)) {
      return yield* invalid("resolver", null, "records and a primary name need a resolver", context)
    }

    let records = options.records
    const eth = records?.addresses?.["eth"] ?? records?.addresses?.["60"]
    if (options.primaryName === true) {
      // The reverse record is the signer's, and must resolve back to it.
      if (names !== 1) return yield* invalid("primaryName", names, "a primary name is set for one name", context)
      if (!isAddressEqual(owner, signer)) {
        return yield* invalid("primaryName", owner, "only the signer's own name can become its primary name", context)
      }
      if (eth !== undefined && !(eth !== null && isAddress(eth) && isAddressEqual(eth, owner))) {
        return yield* invalid("records", eth, "a primary name's ETH address must be its owner", context)
      }
    }

    const managed = resolver === "new" || resolver === "owned"
    if (eth === undefined && (managed || options.primaryName === true)) {
      records = { ...records, addresses: { ...records?.addresses, eth: owner } }
    }

    return { owner, subregistry, resolver, records }
  })

/**
 * The signer a registration write is planned for, and the account that sends its calls: the route's through `via`,
 * else the signer. Commitments and resolver addresses depend on both, so a plan needs them known.
 *
 * @internal
 */
export const accountsOf = Effect.fnUntraced(function*(
  context: PlanContext,
  errorContext: EnsforgeError.Context
): Effect.fn.Return<{ readonly signer: Address; readonly sender: Address }, EnsforgeError.EnsforgeError> {
  const signer = context.account
  if (signer === undefined) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.AccountNotFound({ detail: "a registration's commitments depend on the account" }),
      ...errorContext
    })
  }

  return { signer, sender: (yield* context.sender) ?? signer }
})
