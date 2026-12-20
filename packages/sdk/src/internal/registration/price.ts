import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { hexToBigInt, maxUint64 } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Registration from "../../Registration.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import { blockTimestamp, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { requireRegistrationContracts } from "./contracts.ts"
import { requireDuration } from "./duration.ts"
import { ethNames } from "./names.ts"
import { acceptedTokenInfo, paymentTokenAddress } from "./payment.ts"

/** @internal */
export const getPrice = Effect.fn("Registration.getPrice")(function*(
  ens: Ensforge.Ensforge,
  options: Registration.getPrice.Parameters
): Effect.fn.Return<Registration.Price, EnsforgeError.EnsforgeError> {
  const context = { operation: "Registration.getPrice", ensName: options.name }
  const { names: [parts] } = yield* Effect.fromResult(ethNames(options.name, context))
  const duration = yield* Effect.fromResult(requireDuration(options.duration, "duration", context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { ...context, ensName: parts.name }))
  // The oracle at the read's block: its owner can replace it, so a past quote uses the oracle of its time (L11).
  const contracts = yield* requireRegistrationContracts(reader)
  const token = yield* Effect.fromResult(paymentTokenAddress(contracts, options.paymentToken, reader.context))
  const registrar = { address: contracts.registrar, abi: Abis.v2.ethRegistrar, contractKind: "registrar" } as const

  const { gracePeriod, info, minDuration, now, quoted, state } = yield* Effect.all({
    // Now, the registrar's own price is the one `register` pays. It refuses a taken name, which the oracle prices.
    quoted: options.at === undefined
      ? readContractOrUndefined(reader, {
        ...registrar,
        functionName: "getRegisterPrice",
        args: [parts.label, duration, token]
      })
      : Effect.undefined,
    state: readContract(reader, {
      address: contracts.ethRegistry,
      abi: Abis.v2.permissionedRegistry,
      functionName: "getState",
      args: [hexToBigInt(parts.labelhash)]
    }),
    gracePeriod: readContract(reader, { ...registrar, functionName: "GRACE_PERIOD" }),
    minDuration: readContract(reader, { ...registrar, functionName: "MIN_REGISTER_DURATION" }),
    now: blockTimestamp(reader),
    info: acceptedTokenInfo(reader, contracts.oracle, token)
  }, { concurrency: "unbounded" })
  if (duration < minDuration) {
    return yield* new RegistrationError.RegistrationError({
      reason: new RegistrationError.DurationTooShort({ duration, detail: `the minimum is ${minDuration} seconds` }),
      ...reader.context
    })
  }

  if (quoted !== undefined) {
    const [base, premium] = quoted

    return { base, premium, total: base + premium, token: info }
  }

  // The registrar prices a name by how long it has been available (ETHRegistrar `_availablePeriod`): that period at
  // `at` gives the premium at a future time. A name not released by then (registered, reserved or in grace) has no
  // premium: the registrar's period would be 0, the starting premium, but it refuses to register the name at all.
  // A period past any premium's end prices its rent alone.
  const time = options.at ?? now
  const end = state.expiry + gracePeriod
  const available = state.expiry === BigInt(0) ? time : time >= end ? time - end : maxUint64
  const [base, premium] = yield* readContract(reader, {
    address: contracts.oracle,
    abi: Abis.v2.standardRentPriceOracle,
    functionName: "getRegisterPrice",
    args: [parts.label, available, duration, token],
    contractKind: "registrar"
  })

  return { base, premium, total: base + premium, token: info }
})
