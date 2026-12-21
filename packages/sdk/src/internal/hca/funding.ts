import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual, parseSignature } from "viem"
import { signTypedData } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import * as HcaError from "../../HcaError.ts"
import type * as HcaExecutor from "../../HcaExecutor.ts"
import type * as Plan from "../../Plan.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { fromViem } from "../errors/fromViem.ts"
import { blockTimestamp, readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { resolveSigner } from "../write/signer.ts"
import type { AccountFields } from "./account.ts"
import type { HcaContracts } from "./deployment.ts"
import { membersOf } from "./executors/make.ts"

/**
 * How the owner funds the HCA for a routed plan, and what the executor charges.
 *
 * @internal
 */
export interface Funding {
  /** Owner transfers (`token.transfer(hca, shortfall)`), sent by the signer before the HCA spends. */
  readonly setupCalls: ReadonlyArray<Plan.Call>
  /** EIP-2612 `permit` and `transferFrom` pairs that open the first HCA execution. */
  readonly firstExecutionCalls: ReadonlyArray<Plan.Call>
  /** The executor's quoted fees, every execution's. */
  readonly fees: ReadonlyArray<Plan.Fee>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

const operation = "Hca.route"

// A permit the owner signs stays valid this long by default, in seconds.
const defaultDeadline = 3600

/**
 * What the HCA spends per token: the plan's balance requirements on the HCA, plus each quoted execution fee with a
 * 5% margin, never above its maximum, as the ENS app budgets intents. Sponsored and native fees cost the HCA nothing.
 *
 * @internal
 */
export const spending = (
  plan: Plan.Plan,
  hca: Address,
  fees: ReadonlyArray<Plan.Fee>
): ReadonlyArray<readonly [token: Address, amount: bigint]> => {
  const required = Arr.flatMap(
    plan.requirements,
    (requirement) =>
      requirement.kind === "balance" && requirement.token !== undefined && requirement.account !== undefined &&
        isAddressEqual(requirement.account, hca)
        ? [[requirement.token, requirement.amount] as const]
        : []
  )
  const budgets = Arr.flatMap(fees, (fee) => {
    if (fee.sponsored || fee.token === "native" || fee.amount === BigInt(0)) return []

    const budget = fee.amount + fee.amount / BigInt(20)

    return [[fee.token, fee.maximum > BigInt(0) && budget > fee.maximum ? fee.maximum : budget] as const]
  })

  return Arr.reduce(
    [...required, ...budgets],
    [] as ReadonlyArray<readonly [Address, bigint]>,
    (totals, [token, amount]) =>
      totals.some(([known]) => isAddressEqual(known, token))
        ? totals.map(([known, total]) => [known, isAddressEqual(known, token) ? total + amount : total] as const)
        : [...totals, [token, amount] as const]
  )
}

// The owner's EIP-2612 signature letting the HCA pull `value`, as a permit and a `transferFrom`; `undefined` when the
// token has no permit.
const permitPull = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  reader: Reader.Reader,
  options: {
    readonly token: Address
    readonly owner: Address
    readonly hca: Address
    readonly value: bigint
    readonly deadline: number
  }
): Effect.fn.Return<ReadonlyArray<Plan.Call> | undefined, EnsforgeError.EnsforgeError> {
  const { token, owner, hca, value } = options
  const permitToken = { address: token, abi: Abis.shared.erc2612 } as const
  const nonce = yield* readContractOrUndefined(reader, { ...permitToken, functionName: "nonces", args: [owner] })
  if (nonce === undefined) return undefined

  // ERC-5267 names the domain; older tokens answer `name()` and `version()` (USDC: "2").
  const reported = yield* readContractOrUndefined(reader, { ...permitToken, functionName: "eip712Domain" })
  const name = reported?.[1] ??
    (yield* readContract(reader, { address: token, abi: Abis.shared.erc20, functionName: "name" }))
  const version = reported?.[2] ??
    (yield* readContractOrUndefined(reader, { ...permitToken, functionName: "version" })) ?? "1"
  const deadline = (yield* blockTimestamp(reader)) + BigInt(options.deadline)

  // The client's signer is the owner: a route sends as the signer's HCA.
  const signer = yield* resolveSigner(ens, reader.chainId, undefined)
  const signature = yield* Effect.tryPromise({
    try: () =>
      signTypedData(signer.wallet, {
        account: signer.account,
        domain: { name, version, chainId: reader.chainId, verifyingContract: token },
        types: {
          Permit: [
            { name: "owner", type: "address" },
            { name: "spender", type: "address" },
            { name: "value", type: "uint256" },
            { name: "nonce", type: "uint256" },
            { name: "deadline", type: "uint256" }
          ]
        },
        primaryType: "Permit",
        message: { owner, spender: hca, value, nonce, deadline }
      }),
    catch: (error) => fromViem(error, { ...reader.context, contract: token, functionName: "permit" })
  })
  const { r, s, v, yParity } = parseSignature(signature)

  return [
    {
      to: token,
      data: encodeFunctionData({
        ...permitToken,
        functionName: "permit",
        args: [owner, hca, value, deadline, Number(v ?? BigInt(27 + yParity)), r, s]
      }),
      value: BigInt(0)
    },
    {
      to: token,
      data: encodeFunctionData({ abi: Abis.shared.erc20, functionName: "transferFrom", args: [owner, hca, value] }),
      value: BigInt(0)
    }
  ]
})

/**
 * How the owner funds the HCA for `plan` (H4): nothing when the HCA holds what it spends. Otherwise the shortfall
 * moves from the owner's wallet, as a transfer the signer sends first for an executor without `send` (`owner()`) or a
 * token without EIP-2612, or as a permit and `transferFrom` opening the first HCA execution for an executor that
 * relays it. The owner signs the permit now.
 *
 * **Details**
 *
 * - `funding: "none"` moves nothing, and fails with `InsufficientTokenBalance` when the HCA holds too little.
 * - A session pulls only its refund token, by permit: any other shortfall fails with `HcaActionNotAllowed`.
 *
 * @internal
 */
export const planFunding = Effect.fnUntraced(function*(input: {
  readonly ens: Ensforge.Ensforge
  readonly context: Write.Write.Via.Context
  readonly contracts: HcaContracts
  readonly account: AccountFields
  readonly plan: Plan.Plan
  readonly executor: HcaExecutor.HcaExecutor<unknown>
  readonly requests: ReadonlyArray<HcaExecutor.HcaExecutor.Request>
  readonly funding: Hca.route.Options["funding"]
}): Effect.fn.Return<Funding, EnsforgeError.EnsforgeError> {
  const { ens, context } = input
  const hca = input.account.address
  const owner = input.requests[0]?.owner ?? input.account.owner ?? context.account
  const session = input.requests[0]?.session
  const members = membersOf(input.executor)
  const reader = yield* Effect.fromResult(Reader.make(ens, {}, { operation, chainId: context.chainId, account: hca }))

  const quote = members.quote
  const fees = quote === undefined
    ? []
    : Arr.flatten(yield* Effect.forEach(input.requests, (request) => quote(request, context, ens)))

  const setupCalls: Array<Plan.Call> = []
  const firstExecutionCalls: Array<Plan.Call> = []
  const warnings: Array<Plan.Warning> = []
  for (const [token, needed] of spending(input.plan, hca, fees)) {
    const balanceOf = (holder: Address) =>
      readContract(reader, { address: token, abi: Abis.shared.erc20, functionName: "balanceOf", args: [holder] })
    const held = yield* balanceOf(hca)
    const shortfall = needed - held
    if (shortfall <= BigInt(0)) continue

    const short = (required: bigint, available: bigint, detail: string) =>
      new WalletError.WalletError({
        reason: new WalletError.InsufficientTokenBalance({ token, required, available, detail }),
        ...reader.context
      })
    if (input.funding === "none") {
      return yield* short(needed, held, `the HCA ${hca} holds too little, and \`funding: "none"\` moves nothing to it`)
    }
    if (owner === undefined) {
      return yield* new WalletError.WalletError({
        reason: new WalletError.AccountNotFound({ detail: "the HCA's owner funds it" }),
        ...reader.context
      })
    }

    const funds = yield* balanceOf(owner)
    if (funds < shortfall) {
      return yield* short(shortfall, funds, `the owner ${owner} cannot cover what the HCA ${hca} lacks`)
    }

    const deadline = typeof input.funding === "object" ? input.funding.deadline ?? defaultDeadline : defaultDeadline
    const pull = members.send === undefined
      ? undefined
      : yield* permitPull(ens, reader, { token, owner, hca, value: shortfall, deadline })
    if (session !== undefined && (pull === undefined || !isAddressEqual(token, session.terms.refundToken))) {
      return yield* new HcaError.HcaError({
        reason: new HcaError.HcaActionNotAllowed({
          detail: `the HCA needs ${shortfall} more of ${token}, and a session pulls only its refund token ` +
            `${session.terms.refundToken} with a permit: fund the HCA first, or send as the owner`
        }),
        ...reader.context
      })
    }

    if (pull === undefined) {
      setupCalls.push({
        to: token,
        data: encodeFunctionData({ abi: Abis.shared.erc20, functionName: "transfer", args: [hca, shortfall] }),
        value: BigInt(0)
      })
    } else {
      firstExecutionCalls.push(...pull)
    }
    warnings.push({
      code: "HCA_FUNDING",
      message: `${shortfall} of ${token} moves from your wallet to your HCA ${hca} to pay for this.`
    })
  }

  return { setupCalls, firstExecutionCalls, fees, warnings }
})
