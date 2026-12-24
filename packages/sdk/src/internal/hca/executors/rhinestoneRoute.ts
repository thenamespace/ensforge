import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Str from "effect/String"
import {
  type Address,
  encodeFunctionData,
  erc20Abi,
  hashTypedData,
  type Hex,
  isAddressEqual,
  type TypedDataDefinition,
  zeroAddress
} from "viem"

import * as HcaError from "../../../HcaError.ts"
import type * as HcaExecutor from "../../../HcaExecutor.ts"
import type * as Plan from "../../../Plan.ts"
import type { HcaContracts } from "../deployment.ts"

// The orchestrator's prepared route is untrusted data: for an owner-signed intent nothing on chain limits what it runs,
// so the executor checks it against the request before anything is signed (as the ENS app's `checkOwnerIntentRoute`
// does). Session intents are bounded on chain by the validator; for them only the refund is checked, against the
// session's caps.

/** IntentExecutor `Type.ERC7579` + `SigMode.ERC1271`: the call array runs as one atomic batch. */
const ownerMode: Hex = `0x0201${Str.repeat(30)("00")}`

const Uint = Schema.Union([Schema.BigInt, Schema.BigIntFromString])
const HexString = Schema.TemplateLiteral(["0x", Schema.String])
const None = Schema.Array(Schema.Unknown).check(Schema.isMaxLength(0))

const GasRefund = Schema.Struct({ token: HexString, exchangeRate: Uint, overhead: Uint })

/** A single-chain, unfunded IntentExecutor route: the only shape the executor signs. */
const Route = Schema.Struct({
  intentOp: Schema.Struct({
    sponsor: HexString,
    nonce: Schema.optional(Uint),
    elements: Schema.Tuple([
      Schema.Struct({
        chainId: Uint,
        idsAndAmounts: None,
        spendTokens: None,
        mandate: Schema.Struct({
          recipient: HexString,
          destinationChainId: Uint,
          tokenOut: None,
          preClaimOps: Schema.Struct({ ops: None }),
          destinationOps: Schema.Struct({
            vt: HexString,
            ops: Schema.Array(Schema.Struct({ to: HexString, value: Uint, data: HexString }))
          }),
          qualifier: Schema.Struct({
            settlementContext: Schema.Struct({
              settlementLayer: Schema.Literal("INTENT_EXECUTOR"),
              fundingMethod: Schema.Literal("NO_FUNDING"),
              using7579: Schema.Literal(true),
              gasRefund: GasRefund
            })
          })
        })
      })
    ])
  })
})

// Only the fields a quote reads; anything else in the route may differ.
const Quoted = Schema.Struct({
  intentRoute: Schema.Struct({
    intentOp: Schema.Struct({
      elements: Schema.Array(Schema.Struct({
        mandate: Schema.Struct({
          qualifier: Schema.Struct({ settlementContext: Schema.Struct({ gasRefund: GasRefund }) })
        })
      })),
      signedMetadata: Schema.optional(Schema.Struct({
        gasPrices: Schema.optional(Schema.Record(Schema.String, Schema.String))
      }))
    }),
    intentCost: Schema.optional(Schema.Struct({
      tokensSpent: Schema.optional(Schema.Record(
        Schema.String,
        Schema.Record(
          Schema.String,
          Schema.Struct({ locked: Schema.optional(Schema.String), unlocked: Schema.optional(Schema.String) })
        )
      ))
    }))
  })
})

/**
 * A route's gas refund: the token, its price in gas, the signed cap and the gas overhead.
 *
 * @internal
 */
export interface RouteRefund {
  readonly token: Address
  readonly exchangeRate: bigint
  /** The most the executor may pull (`overhead >> 128`). */
  readonly amount: bigint
  readonly gasOverhead: bigint
}

/**
 * Refund ceilings: a session's terms, or the owner's limits for owner-signed intents.
 *
 * @internal
 */
export interface RefundCaps {
  readonly token: Address
  readonly maxExchangeRate: bigint
  readonly maxGasOverhead: bigint
  readonly maxAmount: bigint
}

const refundOf = (gasRefund: typeof GasRefund.Type): RouteRefund => ({
  token: gasRefund.token,
  exchangeRate: gasRefund.exchangeRate,
  amount: gasRefund.overhead >> BigInt(128),
  gasOverhead: gasRefund.overhead & ((BigInt(1) << BigInt(128)) - BigInt(1))
})

/**
 * The gas refund a prepared transaction would be signed with; `undefined` when it has none (sponsored) or the route is
 * not one the executor reads.
 *
 * @internal
 */
export const routeRefund = (prepared: unknown): RouteRefund | undefined => {
  const quoted = Schema.decodeUnknownOption(Quoted)(prepared)
  if (Option.isNone(quoted)) return undefined
  const [element] = quoted.value.intentRoute.intentOp.elements
  if (element === undefined) return undefined

  const refund = refundOf(element.mandate.qualifier.settlementContext.gasRefund)

  return isAddressEqual(refund.token, zeroAddress) ? undefined : refund
}

/**
 * What a quoted route costs in its refund token: the larger of the spend the orchestrator quotes and the most its
 * refund can pull for `gasLimit` (`(gas + 2 × overhead) × gas price × rate`, the ENS app's `legFeeUsdc`), never above
 * the signed cap.
 *
 * @internal
 */
export const routeFee = (
  prepared: unknown,
  options: { readonly chainId: number; readonly gasLimit: bigint }
): { readonly refund: RouteRefund; readonly amount: bigint } | undefined => {
  const refund = routeRefund(prepared)
  const quoted = Schema.decodeUnknownOption(Quoted)(prepared)
  if (refund === undefined || Option.isNone(quoted)) return undefined

  const route = quoted.value.intentRoute
  const chain = String(options.chainId)
  // The orchestrator echoes token addresses in lowercase.
  const spent = Option.getOrUndefined(Arr.findFirst(
    Record.toEntries(route.intentCost?.tokensSpent?.[chain] ?? {}),
    ([token]) => Str.toLowerCase(token) === Str.toLowerCase(refund.token)
  ))?.[1]
  // An amount that is not a whole number counts as missing, so the fee falls back to the signed cap.
  const uint = (text: string | undefined) => Option.getOrUndefined(Schema.decodeUnknownOption(Uint)(text))
  const spend = (uint(spent?.locked) ?? BigInt(0)) + (uint(spent?.unlocked) ?? BigInt(0))
  const gasPrice = uint(route.intentOp.signedMetadata?.gasPrices?.[chain])
  const wei = BigInt(10) ** BigInt(18)
  const pull = gasPrice === undefined
    ? refund.amount
    : ((options.gasLimit + BigInt(2) * refund.gasOverhead) * gasPrice * refund.exchangeRate + wei - BigInt(1))
      / wei
  const capped = refund.amount > BigInt(0) && pull > refund.amount ? refund.amount : pull

  return { refund, amount: capped > spend ? capped : spend }
}

/**
 * Each way `refund` exceeds `caps`, as `<field> <quoted> > <cap>`.
 *
 * @internal
 */
export const refundViolations = (refund: RouteRefund, caps: RefundCaps): ReadonlyArray<string> => [
  ...(isAddressEqual(refund.token, caps.token) ? [] : [`refund token ${refund.token}`]),
  ...(refund.exchangeRate > caps.maxExchangeRate
    ? [`exchange rate ${refund.exchangeRate} > ${caps.maxExchangeRate}`]
    : []),
  ...(refund.gasOverhead > caps.maxGasOverhead ? [`gas overhead ${refund.gasOverhead} > ${caps.maxGasOverhead}`] : []),
  ...(refund.amount > caps.maxAmount ? [`refund amount ${refund.amount} > ${caps.maxAmount}`] : [])
]

/**
 * The EIP-712 `SingleChainOps` an owner signs for the IntentExecutor.
 *
 * @internal
 */
export const singleChainOps = (options: {
  readonly chainId: number
  readonly intentExecutor: Address
  readonly hca: Address
  readonly nonce: bigint
  readonly ops: ReadonlyArray<Plan.Call>
  readonly gasRefund: { readonly token: Address; readonly exchangeRate: bigint; readonly overhead: bigint }
}): TypedDataDefinition => ({
  domain: {
    name: "IntentExecutor",
    version: "v0.0.1",
    chainId: options.chainId,
    verifyingContract: options.intentExecutor
  },
  types: {
    SingleChainOps: [
      { name: "account", type: "address" },
      { name: "nonce", type: "uint256" },
      { name: "op", type: "Op" },
      { name: "gasRefund", type: "GasRefund" }
    ],
    Op: [{ name: "vt", type: "bytes32" }, { name: "ops", type: "Ops[]" }],
    Ops: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }],
    GasRefund: [
      { name: "token", type: "address" },
      { name: "exchangeRate", type: "uint256" },
      { name: "overhead", type: "uint256" }
    ]
  },
  primaryType: "SingleChainOps",
  message: {
    account: options.hca,
    nonce: options.nonce,
    op: { vt: ownerMode, ops: Arr.map(options.ops, (op) => ({ to: op.to, value: op.value, data: op.data })) },
    gasRefund: options.gasRefund
  }
})

/**
 * What the executor expects of an owner-signed route.
 *
 * @internal
 */
export interface Expected {
  readonly chainId: number
  readonly hca: Address
  readonly calls: ReadonlyArray<Plan.Call>
  readonly intentExecutor: Address
  readonly gasRefundPaymaster: Address
  readonly caps: RefundCaps
  /** The typed data the SDK will have the owner sign, when it says. */
  readonly messages?: {
    readonly origin: ReadonlyArray<TypedDataDefinition>
    readonly destination: TypedDataDefinition
  } | undefined
}

/**
 * M33: why an owner-signed route is not what the executor asked for; empty when it is. The route must run exactly the
 * request's calls (after at most one fee approval to the gas-refund paymaster) from the HCA, on this chain, with no
 * funding or claims, and a refund within the caps. With the SDK's signing messages, they must sign that same
 * `SingleChainOps`.
 *
 * @internal
 */
export const routeViolations = (prepared: unknown, expected: Expected): ReadonlyArray<string> => {
  const decoded = Schema.decodeUnknownOption(Schema.Struct({ intentRoute: Route }))(prepared)
  if (Option.isNone(decoded)) return ["not a single-chain, unfunded IntentExecutor route"]

  const { intentOp } = decoded.value.intentRoute
  const [element] = intentOp.elements
  const { mandate } = element
  const { gasRefund } = mandate.qualifier.settlementContext
  const refund = refundOf(gasRefund)
  const chainId = BigInt(expected.chainId)
  const feeApproval: Plan.Call = {
    to: refund.token,
    value: BigInt(0),
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [expected.gasRefundPaymaster, refund.amount]
    })
  }
  const { ops } = mandate.destinationOps
  const calls = ops.length === expected.calls.length + 1 ? [feeApproval, ...expected.calls] : expected.calls
  const sameOps = ops.length === calls.length && Arr.every(
    Arr.zip(ops, calls),
    ([op, call]) =>
      isAddressEqual(op.to, call.to) && op.value === call.value
      && Str.toLowerCase(op.data) === Str.toLowerCase(call.data)
  )
  const sponsored = isAddressEqual(refund.token, zeroAddress) && refund.amount === BigInt(0)

  const problems = [
    ...(isAddressEqual(intentOp.sponsor, expected.hca) ? [] : [`sponsor ${intentOp.sponsor}`]),
    ...(isAddressEqual(mandate.recipient, expected.hca) ? [] : [`recipient ${mandate.recipient}`]),
    ...(element.chainId === chainId && mandate.destinationChainId === chainId ? [] : ["chain"]),
    ...(Str.toLowerCase(mandate.destinationOps.vt) === ownerMode ? [] : ["execution mode"]),
    ...(sameOps ? [] : ["calls differ from the request"]),
    ...(sponsored ? [] : refundViolations(refund, expected.caps))
  ]
  if (problems.length > 0 || expected.messages === undefined) return problems
  if (intentOp.nonce === undefined) return ["no nonce to sign"]

  const signed = hashTypedData(singleChainOps({
    chainId: expected.chainId,
    intentExecutor: expected.intentExecutor,
    hca: expected.hca,
    nonce: intentOp.nonce,
    ops: calls,
    gasRefund
  }))
  const { destination, origin } = expected.messages

  return origin.length === 1 && Arr.every(origin, (message) => hashTypedData(message) === signed)
      && hashTypedData(destination) === signed
    ? []
    : ["the signing payload differs from the route"]
}

// An owner intent has no session caps: by default the widest a session can have (20e9 per gas, 100M gas, 100 USDC).
const widestCaps = {
  maxExchangeRate: BigInt(20_000_000_000),
  maxGasOverhead: BigInt(100_000_000),
  maxAmount: BigInt(100_000_000)
}

/**
 * M33: the prepared route, checked before signing, since it comes from the orchestrator. An owner-signed route must
 * be what the request asked for, with a refund within `maxRefund` (default: a session's widest caps). A session's
 * calls are bounded on chain by the validator, so only its refund is checked, against the session's caps. Fails with
 * `HcaRouteRejected`, listing the violations.
 *
 * @internal
 */
export const checkRoute = (
  prepared: unknown,
  input: {
    readonly request: HcaExecutor.HcaExecutor.Request
    readonly contracts: Pick<HcaContracts, "intentExecutor" | "gasRefundPaymaster">
    readonly feeToken: Address
    readonly maxRefund?: HcaExecutor.rhinestone.Options["maxRefund"]
    readonly messages?: Expected["messages"]
  }
): Result.Result<void, HcaError.HcaError> => {
  const { request } = input
  const { session } = request
  const refund = routeRefund(prepared)
  const violations = session !== undefined
    ? refund === undefined ? [] : refundViolations(refund, {
      token: session.terms.refundToken,
      maxExchangeRate: session.terms.maxRefundExchangeRate,
      maxGasOverhead: session.terms.maxRefundGasOverhead,
      maxAmount: session.terms.maxRefundAmount
    })
    : routeViolations(prepared, {
      chainId: request.chainId,
      hca: request.hca,
      calls: request.calls,
      intentExecutor: input.contracts.intentExecutor,
      gasRefundPaymaster: input.contracts.gasRefundPaymaster,
      caps: {
        token: input.feeToken,
        maxExchangeRate: input.maxRefund?.exchangeRate ?? widestCaps.maxExchangeRate,
        maxGasOverhead: input.maxRefund?.gasOverhead ?? widestCaps.maxGasOverhead,
        maxAmount: input.maxRefund?.amount ?? widestCaps.maxAmount
      },
      messages: input.messages
    })

  return violations.length === 0 ? Result.void : Result.fail(
    new HcaError.HcaError({ reason: new HcaError.HcaRouteRejected({ violations }), chainId: request.chainId })
  )
}
