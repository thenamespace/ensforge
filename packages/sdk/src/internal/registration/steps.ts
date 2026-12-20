import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import { type Address, encodeFunctionData, type Hex } from "viem"

import type * as Plan from "../../Plan.ts"
import type { Parts } from "../name/parts.ts"

/**
 * One name of a registration, ready to commit and register.
 *
 * @internal
 */
export interface PreparedName extends Parts {
  readonly commitment: Hex
  readonly resolver: Address
  /** The resolver's deployment, when ensforge deploys one for this name and it has no code yet. */
  readonly deploy: Plan.Call | undefined
  readonly price: { readonly base: bigint; readonly premium: bigint }
  /** When the commitment was made, or `0n` when it has not been. */
  readonly committedAt: bigint
}

/**
 * What every name of a registration shares in its `register` call.
 *
 * @internal
 */
export interface RegisterArguments {
  readonly registrar: Address
  readonly owner: Address
  readonly secret: Hex
  readonly subregistry: Address
  readonly duration: bigint
  readonly token: Address
  readonly referrer: Hex
}

/**
 * Which names still need a commitment, and when the ones made before are ready.
 *
 * **Details**
 *
 * - A commitment younger than the minimum age is waited for, from the latest one's time (M3).
 * - One at or past the maximum age is made again, with `COMMITMENT_RECOMMITTED`: the registrar refuses committing
 *   again only while one is unexpired (L5).
 *
 * @internal
 */
export const pendingCommitments = (
  names: ReadonlyArray<PreparedName>,
  times: { readonly now: bigint; readonly minCommitmentAge: bigint; readonly maxCommitmentAge: bigint }
): {
  readonly toCommit: ReadonlyArray<PreparedName>
  /** The latest time a kept commitment that is not ready was made; registering waits for its age from there. */
  readonly committedAt: bigint | undefined
  readonly warnings: ReadonlyArray<Plan.Warning>
} => {
  const zero = BigInt(0)
  const expired = (name: PreparedName) =>
    name.committedAt !== zero && times.now >= name.committedAt + times.maxCommitmentAge
  const unready = Arr.filter(
    names,
    (name) => name.committedAt !== zero && !expired(name) && times.now < name.committedAt + times.minCommitmentAge
  )

  return {
    toCommit: Arr.filter(names, (name) => name.committedAt === zero || expired(name)),
    committedAt: unready.length === 0
      ? undefined
      : Arr.reduce(unready, zero, (latest, name) => name.committedAt > latest ? name.committedAt : latest),
    warnings: Arr.map(Arr.filter(names, expired), (name) => ({
      code: "COMMITMENT_RECOMMITTED",
      message: `The commitment for ${name.name} expired; it is made again, and registering waits for it again`
    }))
  }
}

/**
 * The `commit` call of one name.
 *
 * @internal
 */
export const commitCall = (registrar: Address, name: PreparedName): Plan.Call => ({
  to: registrar,
  data: encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [name.commitment] }),
  value: BigInt(0)
})

/**
 * The `register` call of one name.
 *
 * @internal
 */
export const registerCall = (registration: RegisterArguments, name: PreparedName): Plan.Call => ({
  to: registration.registrar,
  data: encodeFunctionData({
    abi: Abis.v2.ethRegistrar,
    functionName: "register",
    args: [
      name.label,
      registration.owner,
      registration.secret,
      registration.subregistry,
      name.resolver,
      registration.duration,
      registration.token,
      registration.referrer
    ]
  }),
  value: BigInt(0)
})
