import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Str from "effect/String"
import { decodeFunctionData, size, toFunctionSelector } from "viem"

import type * as Plan from "../../Plan.ts"

// A static cost model, as the ENS app sizes its batches: `eth_estimateGas` cannot price a step that depends on an
// earlier one (the transfer needs the resolver deployed first), and one simulated block is capped at the block gas
// limit. The chain tests check every estimate against real receipts (M23).

/**
 * The gas one migration step may use: within EIP-7825's 2^24 per transaction, with room.
 *
 * @internal
 */
export const stepGasBudget = BigInt(15_000_000)

/**
 * What every transaction costs on top of its calls.
 *
 * @internal
 */
export const stepGasOverhead = BigInt(80_000)

/**
 * The gas of one migrated NameWrapper token: the most a locked one costs, as it deploys a WrapperRegistry (about 480k
 * on the devnet). The step's gas is its transaction's limit, and the controller runs inside the NameWrapper's
 * ERC-1155 receiver check, which keeps 1/64 back: a tight limit runs the controller out of gas, and the NameWrapper
 * reports a "non ERC1155Receiver implementer".
 *
 * @internal
 */
export const wrappedTokenGas = BigInt(800_000)

/**
 * The most NameWrapper tokens one batched transfer may carry and stay within one step.
 *
 * @internal
 */
export const maxWrappedPerTransfer = Number((stepGasBudget - stepGasOverhead) / wrappedTokenGas)

// Gas per byte of calldata a call stores (records, resolver initialization): an SSTORE per word.
const perStoredByte = BigInt(700)

const registrarTransfer = toFunctionSelector("safeTransferFrom(address,address,uint256,bytes)")
const wrapperTransfer = toFunctionSelector("safeTransferFrom(address,address,uint256,uint256,bytes)")
const wrapperBatch = toFunctionSelector("safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)")
const deployProxy = toFunctionSelector("deployProxy(address,uint256,bytes)")
const migrationData = "(string,address,address,address)"
const helperMigrate = toFunctionSelector(
  `migrate(${migrationData}[],${migrationData}[][],${migrationData}[][],(bytes,${migrationData}[][])[])`
)

/**
 * The gas a migration call is budgeted at. It is generous, so a step never exceeds its budget: token transfers by the
 * tokens they move, deployments and other calls by the bytes they store.
 *
 * @internal
 */
export const callGas = (call: Plan.Call): bigint => {
  const selector = Str.slice(0, 10)(call.data)
  const bytes = BigInt(size(call.data))
  if (selector === registrarTransfer) return BigInt(200_000)
  if (selector === wrapperTransfer) return wrappedTokenGas
  if (selector === wrapperBatch) {
    const decoded = decodeFunctionData({ abi: Abis.v1.nameWrapper, data: call.data })

    return wrappedTokenGas * BigInt(decoded.functionName === "safeBatchTransferFrom" ? decoded.args[2].length : 1)
  }
  if (selector === deployProxy) return BigInt(400_000) + perStoredByte * bytes
  if (selector === helperMigrate) {
    const decoded = decodeFunctionData({ abi: Abis.v2.migrationHelper, data: call.data })
    if (decoded.functionName !== "migrate") return wrappedTokenGas
    const [unwrapped, unlocked, locked, children] = decoded.args
    const groups = [...unlocked, ...locked, ...Arr.flatMap(children, (child) => child.groups)]

    return wrappedTokenGas * BigInt(unwrapped.length + Arr.reduce(groups, 0, (total, group) => total + group.length))
  }

  return BigInt(60_000) + perStoredByte * bytes
}

/**
 * One step's share of calls, with the gas it is budgeted at.
 *
 * @internal
 */
export interface Pack {
  readonly calls: ReadonlyArray<Plan.Call>
  readonly gas: bigint
}

/**
 * `calls` packed in order into steps that each stay within {@link stepGasBudget}. A call over the budget on its own
 * gets a step of its own.
 *
 * @internal
 */
export const packByGas = (calls: ReadonlyArray<Plan.Call>): ReadonlyArray<Pack> =>
  Arr.reduce(calls, [] as ReadonlyArray<Pack>, (packs, call) => {
    const gas = callGas(call)
    const last = Arr.last(packs)
    if (Option.isSome(last) && last.value.gas + gas <= stepGasBudget) {
      return [...Arr.dropRight(packs, 1), { calls: [...last.value.calls, call], gas: last.value.gas + gas }]
    }

    return [...packs, { calls: [call], gas: stepGasOverhead + gas }]
  })
