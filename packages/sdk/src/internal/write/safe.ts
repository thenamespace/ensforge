import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import type { Address, Hex } from "viem"
import { getCode } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { fromViem } from "../errors/fromViem.ts"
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
 * A contract without the two reads, or with other answers, is not a Safe. An RPC that fails says nothing: taking a Safe
 * for another account would save its `safeTxHash` as a transaction's hash, or propose a Safe transaction twice.
 *
 * @internal
 */
export const safeOf = Effect.fnUntraced(function*(
  reader: Reader,
  address: Address,
  context: EnsforgeError.Context
): Effect.fn.Return<Safe | undefined, EnsforgeError.EnsforgeError> {
  const code = yield* Effect.tryPromise({
    try: () => getCode(reader.client, { address }),
    catch: (error) => fromViem(error, { ...context, functionName: "eth_getCode" })
  })
  if (code === undefined || code === "0x") return undefined

  // An account of another kind may answer `VERSION` or `getThreshold` with nothing, or with something else.
  const [version, threshold] = yield* Effect.all([
    readContractOrUndefined(reader, { address, abi: safeAbi, functionName: "VERSION" }),
    readContractOrUndefined(reader, { address, abi: safeAbi, functionName: "getThreshold" })
  ], { concurrency: "unbounded" }).pipe(
    Effect.catch((error) =>
      error._tag === "ChainError" && error.isRetryable ? Effect.fail(error) : Effect.succeed([undefined, undefined])
    )
  )

  return version === undefined || threshold === undefined
    ? undefined
    : { address, version, threshold: Number(threshold) }
})
