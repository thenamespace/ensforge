import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { isHex } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Registration from "../../Registration.ts"
import { blockTimestamp, readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { requireRegistrationContracts } from "./contracts.ts"
import { ethNames } from "./names.ts"
import { tokenInfo } from "./payment.ts"

/** @internal */
export const isAvailable = Effect.fn("Registration.isAvailable")(function*(
  ens: Ensforge.Ensforge,
  options: Registration.isAvailable.Parameters
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const context = { operation: "Registration.isAvailable", ensName: options.name }
  const { names: [parts] } = yield* Effect.fromResult(ethNames(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { ...context, ensName: parts.name }))
  const contracts = yield* requireRegistrationContracts(reader)

  // The registrar's `isAvailable` reads the registry alone: a label its oracle does not sell, such as one of two
  // characters, is unregistered there and still cannot be registered.
  const { available, valid } = yield* Effect.all({
    available: readContract(reader, {
      address: contracts.registrar,
      abi: Abis.v2.ethRegistrar,
      functionName: "isAvailable",
      args: [parts.label],
      contractKind: "registrar"
    }),
    valid: readContract(reader, {
      address: contracts.oracle,
      abi: Abis.v2.standardRentPriceOracle,
      functionName: "isValid",
      args: [parts.label]
    })
  }, { concurrency: "unbounded" })

  return available && valid
})

/** @internal */
export const getParameters = Effect.fn("Registration.getParameters")(function*(
  ens: Ensforge.Ensforge,
  options: Registration.getParameters.Parameters
): Effect.fn.Return<Registration.Parameters, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation: "Registration.getParameters" }))
  const contracts = yield* requireRegistrationContracts(reader)
  const registrar = { address: contracts.registrar, abi: Abis.v2.ethRegistrar, contractKind: "registrar" } as const
  const listed = contracts.paymentTokens === undefined
    ? []
    : [contracts.paymentTokens.usdc, contracts.paymentTokens.dai]

  const parameters = yield* Effect.all({
    minCommitmentAge: readContract(reader, { ...registrar, functionName: "MIN_COMMITMENT_AGE" }),
    maxCommitmentAge: readContract(reader, { ...registrar, functionName: "MAX_COMMITMENT_AGE" }),
    minDuration: readContract(reader, { ...registrar, functionName: "MIN_REGISTER_DURATION" }),
    gracePeriod: readContract(reader, { ...registrar, functionName: "GRACE_PERIOD" }),
    tokens: Effect.forEach(listed, (token) =>
      Effect.all({
        info: tokenInfo(reader, token),
        accepted: readContract(reader, {
          address: contracts.oracle,
          abi: Abis.v2.standardRentPriceOracle,
          functionName: "isPaymentToken",
          args: [token]
        })
      }, { concurrency: "unbounded" }), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })

  return {
    registrar: contracts.registrar,
    renewer: contracts.renewer,
    priceOracle: contracts.oracle,
    minCommitmentAge: parameters.minCommitmentAge,
    maxCommitmentAge: parameters.maxCommitmentAge,
    minDuration: parameters.minDuration,
    gracePeriod: parameters.gracePeriod,
    paymentTokens: Arr.map(Arr.filter(parameters.tokens, ({ accepted }) => accepted), ({ info }) => info)
  }
})

/** @internal */
export const getCommitmentStatus = Effect.fn("Registration.getCommitmentStatus")(function*(
  ens: Ensforge.Ensforge,
  options: Registration.getCommitmentStatus.Parameters
): Effect.fn.Return<Registration.CommitmentStatus, EnsforgeError.EnsforgeError> {
  const context = { operation: "Registration.getCommitmentStatus" }
  if (!isHex(options.commitment, { strict: true }) || options.commitment.length !== 66) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "commitment",
        input: options.commitment,
        detail: "a commitment is 32 bytes of hex"
      }),
      ...context
    })
  }

  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const contracts = yield* requireRegistrationContracts(reader)
  const registrar = { address: contracts.registrar, abi: Abis.v2.ethRegistrar, contractKind: "registrar" } as const
  const { committedAt, maxAge, minAge, now } = yield* Effect.all({
    committedAt: readContract(reader, { ...registrar, functionName: "commitmentAt", args: [options.commitment] }),
    minAge: readContract(reader, { ...registrar, functionName: "MIN_COMMITMENT_AGE" }),
    maxAge: readContract(reader, { ...registrar, functionName: "MAX_COMMITMENT_AGE" }),
    now: blockTimestamp(reader)
  }, { concurrency: "unbounded" })

  // `register` deletes the commitment it uses, so `unknown` covers both "never made" and "used".
  if (committedAt === BigInt(0)) return { status: "unknown", committedAt: null, readyAt: null, expiresAt: null }

  const readyAt = committedAt + minAge
  const expiresAt = committedAt + maxAge

  return { status: now < readyAt ? "pending" : now < expiresAt ? "ready" : "expired", committedAt, readyAt, expiresAt }
})
