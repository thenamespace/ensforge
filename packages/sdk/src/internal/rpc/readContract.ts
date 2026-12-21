import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ContractFunctionReturnType,
  encodeFunctionData,
  type Hex,
  multicall3Abi
} from "viem"
import { call as viemCall, getBlock, readContract as viemReadContract } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import { fromViem, isRevert } from "../errors/fromViem.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import { ContractRead, ReadFailure } from "./batch.ts"
import { blockOf, type Reader } from "./reader.ts"

/**
 * One contract read.
 *
 * @internal
 */
export interface Parameters<A extends Abi, F extends ContractFunctionName<A, "pure" | "view">> {
  readonly address: Address
  readonly abi: A
  readonly functionName: F
  readonly args?: ContractFunctionArgs<A, "pure" | "view", F> | undefined
  /** A gas limit for the call; a bounded read runs on its own, outside multicall. */
  readonly gas?: bigint | undefined
  /** The kind of contract, which names the roles of a role revert. */
  readonly contractKind?: ContractKind | undefined
}

type Return<A extends Abi, F extends ContractFunctionName<A, "pure" | "view">> = ContractFunctionReturnType<
  A,
  "pure" | "view",
  F
>

const attempt = <const A extends Abi, F extends ContractFunctionName<A, "pure" | "view">>(
  reader: Reader,
  parameters: Parameters<A, F>
): Effect.Effect<Return<A, F>, ReadFailure> => {
  const args = (parameters.args ?? []) as ReadonlyArray<unknown>
  // Chains without Multicall3, such as a bare devnet, read one call at a time.
  const batcher = parameters.gas === undefined && reader.client.chain?.contracts?.multicall3 !== undefined
    ? stateOf(reader.ens).batcherOf(reader.chainId)
    : undefined

  // viem relates a runtime ABI to its function only through these overloads; the parameters checked it already.
  if (batcher === undefined) {
    return Effect.tryPromise({
      try: () =>
        viemReadContract(reader.client, {
          address: parameters.address,
          abi: parameters.abi as Abi,
          functionName: parameters.functionName,
          args,
          ...(parameters.gas === undefined ? {} : { gas: parameters.gas }),
          ...blockOf(reader)
        }) as Promise<Return<A, F>>,
      catch: (cause) => new ReadFailure({ cause })
    })
  }

  const request = new ContractRead({
    address: parameters.address,
    abi: parameters.abi,
    functionName: parameters.functionName,
    args,
    callData: encodeFunctionData({ abi: parameters.abi as Abi, functionName: parameters.functionName, args } as never),
    blockNumber: reader.blockNumber,
    blockTag: reader.blockTag
  })

  return Effect.request(request, batcher) as Effect.Effect<Return<A, F>, ReadFailure>
}

const contextOf = (reader: Reader, contract: Address, functionName: string): EnsforgeError.Context => ({
  ...reader.context,
  contract,
  functionName
})

/**
 * Reads a contract, batched into one multicall with the reads made in the same tick unless the client turns batching
 * off. Failures are ensforge errors.
 *
 * @internal
 */
export const readContract = <const A extends Abi, F extends ContractFunctionName<A, "pure" | "view">>(
  reader: Reader,
  parameters: Parameters<A, F>
): Effect.Effect<Return<A, F>, EnsforgeError.EnsforgeError> =>
  Effect.mapError(
    attempt(reader, parameters),
    (failure) =>
      fromViem(
        failure.cause,
        contextOf(reader, parameters.address, parameters.functionName),
        parameters.contractKind
      )
  )

/**
 * `readContract` that succeeds with `undefined` when the call reverts, such as `ownerOf` on an expired token. Other
 * failures still fail.
 *
 * @internal
 */
export const readContractOrUndefined = <const A extends Abi, F extends ContractFunctionName<A, "pure" | "view">>(
  reader: Reader,
  parameters: Parameters<A, F>
): Effect.Effect<Return<A, F> | undefined, EnsforgeError.EnsforgeError> =>
  attempt(reader, parameters).pipe(
    Effect.catchIf((failure) => isRevert(failure.cause), () => Effect.undefined),
    Effect.mapError((failure) =>
      fromViem(failure.cause, contextOf(reader, parameters.address, parameters.functionName), parameters.contractKind)
    )
  )

/**
 * An `eth_call` with raw calldata, outside the batch. `ccipRead: false` keeps it from contacting a gateway, so an
 * `OffchainLookup` revert comes back as a failure.
 *
 * @internal
 */
export const call = (
  reader: Reader,
  options: { readonly to: Address; readonly data: Hex; readonly ccipRead?: boolean | undefined }
): Effect.Effect<Hex | undefined, ReadFailure> =>
  Effect.tryPromise({
    // viem reads `ccipRead` from the client, not the call. The signal fires when the read is interrupted, and cancels
    // the gateway requests in flight.
    try: (signal) =>
      viemCall(options.ccipRead === false ? { ...reader.client, ccipRead: false } : reader.client, {
        to: options.to,
        data: options.data,
        requestOptions: { signal },
        ...blockOf(reader)
      }),
    catch: (cause) => new ReadFailure({ cause })
  }).pipe(Effect.map((result) => result.data))

/**
 * The timestamp of the block a read runs at, so expiry and grace follow chain time. With Multicall3 it joins the
 * batch of the other reads.
 *
 * @internal
 */
export const blockTimestamp = (reader: Reader): Effect.Effect<bigint, EnsforgeError.EnsforgeError> => {
  const multicall3 = reader.client.chain?.contracts?.multicall3?.address
  if (multicall3 !== undefined) {
    return readContract(reader, { address: multicall3, abi: multicall3Abi, functionName: "getCurrentBlockTimestamp" })
  }

  return Effect.tryPromise({
    try: () => getBlock(reader.client, blockOf(reader)),
    catch: (cause) => fromViem(cause, { ...reader.context, functionName: "eth_getBlockByNumber" })
  }).pipe(Effect.map((block) => block.timestamp))
}
