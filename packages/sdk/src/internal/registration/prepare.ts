import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, type Hex, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import * as ResolverError from "../../ResolverError.ts"
import type { Parts } from "../name/parts.ts"
import { recordCalls } from "../records/write/calls.ts"
import { accountResolver } from "../resolver/account.ts"
import { deployPermissionedResolver, writersOf } from "../resolver/deploy.ts"
import { hasCode } from "../reverse/calls.ts"
import { blockTimestamp, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { makeCommitment, resolverSalt } from "./commitment.ts"
import { type RegistrationContracts, requireRegistrationContracts } from "./contracts.ts"
import { requireDuration } from "./duration.ts"
import { type RegistrationInput, registrationInput } from "./input.ts"
import { ethNames } from "./names.ts"
import { paymentTokenAddress, requirePaymentToken } from "./payment.ts"
import { referrerOf } from "./referrer.ts"
import type { PreparedName, RegisterArguments } from "./steps.ts"

/**
 * A checked registration and everything its plan needs.
 *
 * @internal
 */
export interface PreparedRegistration extends RegisterArguments {
  readonly contracts: RegistrationContracts
  readonly names: ReadonlyArray<PreparedName>
  readonly resolver: RegistrationInput["resolver"]
  readonly records: RegistrationInput["records"]
  readonly total: bigint
  /** The sender's shared resolver, when the names use it, with its deployment when it has no code yet. */
  readonly owned: { readonly address: Address; readonly deploy: Plan.Call | undefined } | undefined
  readonly warnings: ReadonlyArray<Plan.Warning>
  readonly minCommitmentAge: bigint
  readonly maxCommitmentAge: bigint
  readonly now: bigint
}

/**
 * Checks a registration and computes what its plan needs in two batched rounds: availability, validity, prices and
 * the registrar's parameters, then each name's commitment and resolver. Fails before anything is sent when a name
 * cannot be registered.
 *
 * **Details**
 *
 * - `sender` is the account that sends `register`, the route's account through `via`: it deploys the resolvers, so
 *   their addresses, and with them the commitments, depend on it.
 * - A resolver or subregistry without code would take the calls and do nothing (M1), so both are refused.
 *
 * @internal
 */
export const prepareRegistration = Effect.fnUntraced(function*(
  reader: Reader,
  options: Registration.RegisterOptions,
  accounts: { readonly signer: Address; readonly sender: Address; readonly secret: Hex }
): Effect.fn.Return<PreparedRegistration, EnsforgeError.EnsforgeError> {
  const { secret, sender, signer } = accounts
  const { names, warnings } = yield* Effect.fromResult(ethNames(options.names, reader.context))
  const duration = yield* Effect.fromResult(requireDuration(options.duration, "duration", reader.context))
  const input = yield* Effect.fromResult(registrationInput(options, signer, names.length, reader.context))
  const referrer = yield* Effect.fromResult(referrerOf(options.referrer, reader.context))
  const contracts = yield* requireRegistrationContracts(reader)
  const token = yield* Effect.fromResult(paymentTokenAddress(contracts, options.paymentToken, reader.context))
  // Through a route, the shared resolver is the route's account's own, as in the ENS app.
  const owned = input.resolver === "owned"
    ? yield* accountResolver(reader, contracts.v2, { account: sender, writers: writersOf(sender, signer, signer) })
    : undefined
  const explicit = input.resolver !== null && input.resolver !== "owned" && input.resolver !== "new"
    ? input.resolver
    : undefined
  const subregistry = isAddressEqual(input.subregistry, zeroAddress) ? undefined : input.subregistry
  const registrar = { address: contracts.registrar, abi: Abis.v2.ethRegistrar, contractKind: "registrar" } as const

  const round = yield* Effect.all({
    resolverDeployed: explicit === undefined ? Effect.succeed(true) : hasCode(reader, explicit),
    subregistryDeployed: subregistry === undefined ? Effect.succeed(true) : hasCode(reader, subregistry),
    quotes: Effect.forEach(names, (parts) =>
      Effect.all({
        available: readContract(reader, { ...registrar, functionName: "isAvailable", args: [parts.label] }),
        valid: readContract(reader, {
          address: contracts.oracle,
          abi: Abis.v2.standardRentPriceOracle,
          functionName: "isValid",
          args: [parts.label]
        }),
        price: readContractOrUndefined(reader, {
          ...registrar,
          functionName: "getRegisterPrice",
          args: [parts.label, duration, token]
        })
      }, { concurrency: "unbounded" }), { concurrency: "unbounded" }),
    accepted: requirePaymentToken(reader, contracts.oracle, token),
    minDuration: readContract(reader, { ...registrar, functionName: "MIN_REGISTER_DURATION" }),
    minCommitmentAge: readContract(reader, { ...registrar, functionName: "MIN_COMMITMENT_AGE" }),
    maxCommitmentAge: readContract(reader, { ...registrar, functionName: "MAX_COMMITMENT_AGE" }),
    now: blockTimestamp(reader)
  }, { concurrency: "unbounded" })

  if (explicit !== undefined && !round.resolverDeployed) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotDeployed({ resolver: explicit }),
      ...reader.context
    })
  }
  if (subregistry !== undefined && !round.subregistryDeployed) {
    return yield* new NameError.NameError({
      reason: new NameError.RegistryNotFound({ detail: `no contract is deployed at the subregistry ${subregistry}` }),
      ...reader.context,
      contract: subregistry
    })
  }
  if (duration < round.minDuration) {
    return yield* new RegistrationError.RegistrationError({
      reason: new RegistrationError.DurationTooShort({
        duration,
        detail: `the minimum is ${round.minDuration} seconds`
      }),
      ...reader.context
    })
  }
  for (const [index, parts] of names.entries()) {
    const quote = round.quotes[index]
    if (quote?.valid !== true) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidName({ input: parts.name, detail: "the registrar sells no such label" }),
        ...reader.context,
        ensName: parts.name
      })
    }
    if (!quote.available) {
      return yield* new NameError.NameError({
        reason: new NameError.NameNotAvailable({}),
        ...reader.context,
        ensName: parts.name
      })
    }
  }

  const registration = {
    registrar: contracts.registrar,
    owner: input.owner,
    secret,
    subregistry: input.subregistry,
    duration,
    token,
    referrer
  }
  const prepared = yield* Effect.forEach(names, (parts, index) =>
    prepareName(reader, {
      contracts,
      parts,
      registration,
      deployer: sender,
      writers: writersOf(sender, input.owner, signer),
      resolver: owned?.address ?? explicit ?? (input.resolver === null ? zeroAddress : undefined),
      records: input.records,
      price: round.quotes[index]?.price ?? [BigInt(0), BigInt(0)]
    }), { concurrency: "unbounded" })

  return {
    ...registration,
    contracts,
    names: prepared,
    resolver: input.resolver,
    records: input.records,
    total: Arr.reduce(prepared, BigInt(0), (sum, name) => sum + name.price.base + name.price.premium),
    owned,
    warnings: [...warnings, ...(owned?.warnings ?? [])],
    minCommitmentAge: round.minCommitmentAge,
    maxCommitmentAge: round.maxCommitmentAge,
    now: round.now
  }
})

// A name's resolver, commitment and, when it was committed before, commitment time.
const prepareName = Effect.fnUntraced(function*(
  reader: Reader,
  options: {
    readonly contracts: RegistrationContracts
    readonly parts: Parts
    readonly registration: RegisterArguments
    readonly deployer: Address
    readonly writers: ReadonlyArray<Address>
    /** The resolver every name shares; `undefined` deploys one for this name. */
    readonly resolver: Address | undefined
    readonly records: RegistrationInput["records"]
    readonly price: readonly [bigint, bigint]
  }
): Effect.fn.Return<PreparedName, EnsforgeError.EnsforgeError> {
  const { parts, registration } = options
  // The commitment holds the resolver's address, so a new one is a CREATE2 proxy salted from the secret: a resumed
  // registration recomputes the same address. Its records are written while it initializes.
  const deployment = options.resolver === undefined
    ? deployPermissionedResolver(options.contracts.v2, {
      deployer: options.deployer,
      writers: options.writers,
      grants: [],
      salt: resolverSalt(registration.secret, parts.label),
      records: options.records === undefined
        ? []
        : yield* recordCalls(parts, options.records, { keying: "name" }, reader.context)
    })
    : undefined
  const resolver = options.resolver ?? deployment?.address ?? zeroAddress
  const commitment = makeCommitment({
    label: parts.label,
    owner: registration.owner,
    secret: registration.secret,
    subregistry: registration.subregistry,
    resolver,
    duration: registration.duration,
    referrer: registration.referrer
  })

  // The commitment may be on chain already (`Registration.commit`, or an interrupted registration); its resolver can
  // only have been deployed if it is.
  const committedAt = yield* readContract(reader, {
    address: registration.registrar,
    abi: Abis.v2.ethRegistrar,
    functionName: "commitmentAt",
    args: [commitment],
    contractKind: "registrar"
  })
  const deployed = committedAt !== BigInt(0) && deployment !== undefined ? yield* hasCode(reader, resolver) : false

  return {
    ...parts,
    commitment,
    resolver,
    deploy: deployed ? undefined : deployment?.call,
    price: { base: options.price[0], premium: options.price[1] },
    committedAt
  }
})
