import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, hexToBigInt } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Registration from "../../Registration.ts"
import type { Parts } from "../name/parts.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { type RegistrationContracts, requireRegistrationContracts } from "./contracts.ts"
import { requireDuration } from "./duration.ts"
import { ethNames } from "./names.ts"
import { paymentTokenAddress, tokenInfo } from "./payment.ts"
import { renewedEarlier } from "./planned.ts"

/**
 * The price of renewing one name, and the contract that renews it and takes the payment.
 *
 * @internal
 */
export interface RenewalQuote {
  readonly name: string
  readonly label: string
  readonly route: Registration.RenewalRoute
  readonly spender: Address
  readonly amount: bigint
  /** The name's expiry before the renewal, on its route's registrar, after the earlier renewals of the same send. */
  readonly expiry: bigint
  /** Seconds the renewal adds; `0n` for a name that already reaches `until`. */
  readonly duration: bigint
}

/**
 * How long a renewal lasts: one duration for every name, or each name up to one expiry.
 *
 * @internal
 */
export type RenewalLength =
  | { readonly duration: bigint; readonly until?: undefined }
  | { readonly until: bigint; readonly duration?: undefined }

/**
 * How long a renewal lasts, from its options, checked before any read.
 *
 * @internal
 */
export const renewalLength = (
  options: { readonly duration?: unknown; readonly until?: unknown },
  context: EnsforgeError.Context
): Result.Result<RenewalLength, InputError.InputError> => {
  const { duration, until } = options
  if (until === undefined) {
    return Result.map(requireDuration(duration, "duration", context), (seconds) => ({ duration: seconds }))
  }

  return typeof until === "bigint" ? Result.succeed({ until }) : Result.fail(
    new InputError.InputError({
      reason: new InputError.InvalidDuration({
        input: until,
        detail: "`until` is a bigint Unix time in seconds, such as `1_900_000_000n`"
      }),
      ...context
    })
  )
}

/**
 * Quotes renewals in two batched rounds. Both renewers are asked whether each name is renewable and its expiry is
 * read on each route's registrar; then the route that takes it prices its duration (to `until` when given). The
 * ETHRegistrar comes first, then ETHRenewerV1 for names still on ENSv1 (D8.4, M5). Both share the `IETHRenewer` ABI.
 *
 * @internal
 */
export const quoteRenewals = (
  reader: Reader.Reader,
  contracts: RegistrationContracts,
  options: { readonly names: ReadonlyArray<Parts>; readonly token: Address; readonly length: RenewalLength }
): Effect.Effect<ReadonlyArray<RenewalQuote>, EnsforgeError.EnsforgeError> => {
  const baseRegistrar = reader.ens.deployment.v1?.contracts.baseRegistrar
  const renewable = (address: Address, label: string) =>
    readContractOrUndefined(reader, {
      address,
      abi: Abis.v2.ethRegistrar,
      functionName: "isRenewable",
      args: [label]
    })

  return Effect.forEach(options.names, (parts) =>
    Effect.gen(function*() {
      const { v1, v1Expiry, v2, v2Expiry } = yield* Effect.all({
        v2: renewable(contracts.registrar, parts.label),
        v1: renewable(contracts.renewer, parts.label),
        v2Expiry: readContractOrUndefined(reader, {
          address: contracts.ethRegistry,
          abi: Abis.v2.permissionedRegistry,
          functionName: "findExpiry",
          args: [parts.label]
        }),
        v1Expiry: baseRegistrar === undefined ? Effect.undefined : readContractOrUndefined(reader, {
          address: baseRegistrar,
          abi: Abis.v1.baseRegistrar,
          functionName: "nameExpires",
          args: [hexToBigInt(parts.labelhash)]
        })
      }, { concurrency: "unbounded" })
      const chosen = v2 === true
        ? { route: "v2-registrar" as const, spender: contracts.registrar, expiry: v2Expiry }
        : v1 === true
        ? { route: "v1-renewer" as const, spender: contracts.renewer, expiry: v1Expiry }
        : undefined
      if (chosen === undefined) {
        return yield* new NameError.NameError({
          reason: new NameError.NameNotRenewable({
            detail: `${parts.name} is neither registered nor in its grace period`
          }),
          ...reader.context,
          ensName: parts.name
        })
      }

      const expiry = (chosen.expiry ?? BigInt(0)) + renewedEarlier(reader, chosen.spender, parts.label)
      const { until } = options.length
      const duration = until === undefined
        ? options.length.duration ?? BigInt(0)
        : until > expiry
        ? until - expiry
        : BigInt(0)
      // A price read that reverts, such as one too short, fails here, typed.
      const amount = until !== undefined && duration === BigInt(0) ? BigInt(0) : yield* readContract(reader, {
        address: chosen.spender,
        abi: Abis.v2.ethRegistrar,
        functionName: "getRenewPrice",
        args: [parts.label, duration, options.token],
        contractKind: "registrar"
      })

      return {
        name: parts.name,
        label: parts.label,
        route: chosen.route,
        spender: chosen.spender,
        amount,
        expiry,
        duration
      }
    }), { concurrency: "unbounded" })
}

/** @internal */
export const getRenewalPrice = Effect.fn("Registration.getRenewalPrice")(function*(
  ens: Ensforge.Ensforge,
  options: Registration.getRenewalPrice.Parameters
): Effect.fn.Return<Registration.RenewalPrice, EnsforgeError.EnsforgeError> {
  const context = { operation: "Registration.getRenewalPrice" }
  const { names } = yield* Effect.fromResult(ethNames(options.names, context))
  const length = yield* Effect.fromResult(renewalLength(options, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const contracts = yield* requireRegistrationContracts(reader)
  const token = yield* Effect.fromResult(paymentTokenAddress(contracts, options.paymentToken, reader.context))

  // Each route's price read enforces its own oracle's payment tokens: a refused token fails as unsupported, not on its
  // (maybe missing) ERC-20 metadata.
  const { info, quotes } = yield* Effect.all({
    quotes: Effect.result(quoteRenewals(reader, contracts, { names, token, length })),
    info: Effect.result(tokenInfo(reader, token))
  }, { concurrency: "unbounded" })
  const quoted = yield* Effect.fromResult(quotes)

  return {
    total: Arr.reduce(quoted, BigInt(0), (sum, quote) => sum + quote.amount),
    token: yield* Effect.fromResult(info),
    items: Arr.map(quoted, ({ amount, duration, expiry, name, route }) => ({ name, route, amount, expiry, duration }))
  }
})
