import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, bytesToHex, encodeAbiParameters, type Hex, keccak256, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import type * as Registration from "../../Registration.ts"
import { requireAddress } from "../address.ts"
import { requireDuration } from "./duration.ts"
import { requireSecret } from "./input.ts"
import { ethNames } from "./names.ts"
import { referrerOf } from "./referrer.ts"

/**
 * What a registration commits to (ETHRegistrar `makeCommitment`).
 *
 * @internal
 */
export interface CommitmentInput {
  readonly label: string
  readonly owner: Address
  readonly secret: Hex
  readonly subregistry: Address
  readonly resolver: Address
  readonly duration: bigint
  readonly referrer: Hex
}

/**
 * `keccak256(abi.encode(label, owner, secret, subregistry, resolver, duration, referrer))`, as ETHRegistrar computes
 * it.
 *
 * @internal
 */
export const makeCommitment = (input: CommitmentInput): Hex =>
  keccak256(
    encodeAbiParameters(
      [
        { type: "string" },
        { type: "address" },
        { type: "bytes32" },
        { type: "address" },
        { type: "address" },
        { type: "uint64" },
        { type: "bytes32" }
      ],
      [input.label, input.owner, input.secret, input.subregistry, input.resolver, input.duration, input.referrer]
    )
  )

/**
 * A random 32-byte commitment secret. Anyone who can guess it can front-run the reveal, so it comes from the
 * platform's cryptographic generator, not Effect's `Random`, which is `Math.random`.
 *
 * @internal
 */
export const drawSecret: Effect.Effect<Hex> = Effect.sync(() =>
  bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32)))
)

/**
 * The CREATE2 salt of the resolver deployed for `label`. It comes from the secret, so a resumed registration
 * recomputes the address its commitment contains.
 *
 * @internal
 */
export const resolverSalt = (secret: Hex, label: string): bigint =>
  BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "string" }], [secret, label])))

/**
 * The commitment of a registration's options, checked as a registration checks them.
 *
 * @internal
 */
export const commitmentOf = (
  input: Registration.makeCommitment.Input,
  context: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> =>
  Result.gen(function*() {
    const { names: [parts] } = yield* ethNames(input.name, context)

    return makeCommitment({
      label: parts.label,
      owner: yield* requireAddress(input.owner, "owner", context),
      secret: yield* requireSecret(input.secret, context),
      subregistry: input.subregistry === undefined
        ? zeroAddress
        : yield* requireAddress(input.subregistry, "subregistry", context),
      resolver: input.resolver === null ? zeroAddress : yield* requireAddress(input.resolver, "resolver", context),
      duration: yield* requireDuration(input.duration, "duration", context),
      referrer: yield* referrerOf(input.referrer, context)
    })
  })
