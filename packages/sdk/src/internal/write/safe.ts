import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import type { Address, Hex } from "viem"
import { getCode } from "viem/actions"

import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

const safeAbi = Abis.safe.interfaces.safe

/**
 * A Safe account: what tells it apart from other contract accounts.
 *
 * @internal
 */
export interface Safe {
  readonly address: Address
  readonly version: string
  /** How many owners must sign a Safe transaction. */
  readonly threshold: number
}

/**
 * A Safe transaction the wallet proposed: the `safeTxHash` the owners sign, and the block to look for its execution
 * from.
 *
 * @internal
 */
export interface Proposal {
  readonly safeTxHash: Hex
  readonly fromBlock: bigint
}

/**
 * The Safe at `address`, or `undefined` for any other account: a Safe has code, a `VERSION` and a threshold.
 *
 * **Details**
 *
 * The check is a probe, so a failed read means "not a Safe": a wallet that is not a Safe must never fail its writes
 * over it.
 *
 * @internal
 */
export const safeOf = (reader: Reader, address: Address): Effect.Effect<Safe | undefined> =>
  Effect.gen(function*() {
    const code = yield* Effect.tryPromise(() => getCode(reader.client, { address }))
    if (code === undefined || code === "0x") return undefined

    const [version, threshold] = yield* Effect.all([
      readContractOrUndefined(reader, { address, abi: safeAbi, functionName: "VERSION" }),
      readContractOrUndefined(reader, { address, abi: safeAbi, functionName: "getThreshold" })
    ], { concurrency: "unbounded" })

    return version === undefined || threshold === undefined
      ? undefined
      : { address, version, threshold: Number(threshold) }
  }).pipe(Effect.orElseSucceed(() => undefined))
