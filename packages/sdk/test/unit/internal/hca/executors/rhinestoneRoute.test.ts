import { assert, describe, it } from "@effect/vitest"
import {
  checkRoute,
  refundViolations,
  routeFee,
  routeRefund,
  routeViolations,
  singleChainOps
} from "@ensforge/sdk/internal/hca/executors/rhinestoneRoute"
import * as Result from "effect/Result"
import type { TypedDataDefinition } from "viem"

import {
  call,
  chainId,
  contracts,
  elsewhere,
  feeApproval,
  hca,
  prepared,
  refund,
  request,
  session,
  usdc
} from "./rhinestone.fixture.ts"

const expected = {
  chainId,
  hca,
  calls: [call],
  intentExecutor: contracts.intentExecutor,
  gasRefundPaymaster: contracts.gasRefundPaymaster,
  caps: {
    token: usdc,
    maxExchangeRate: BigInt(20_000_000_000),
    maxGasOverhead: BigInt(100_000_000),
    maxAmount: BigInt(100_000_000)
  }
}

// What the owner signs for a route: the route's `SingleChainOps` over `ops`.
const message = (
  ops: ReadonlyArray<typeof call>,
  gasRefund = {
    token: usdc,
    exchangeRate: refund.exchangeRate,
    overhead: (refund.amount << BigInt(128)) | refund.gasOverhead
  }
): TypedDataDefinition =>
  singleChainOps({
    chainId,
    intentExecutor: contracts.intentExecutor,
    hca,
    nonce: BigInt(9),
    ops,
    gasRefund
  })

describe("routeViolations", () => {
  const paid = [feeApproval(contracts.gasRefundPaymaster, refund.amount), call]

  it("accepts a route that runs the request after the fee approval, signing that route", () => {
    const signed = message(paid)

    const violations = routeViolations(prepared({ calls: paid, refund }), {
      ...expected,
      messages: { origin: [signed], destination: signed }
    })

    assert.deepStrictEqual(violations, [])
  })

  const route = prepared({ calls: [call] })
  const [element] = route.intentRoute.intentOp.elements
  const withElement = (changed: object) => ({
    intentRoute: {
      ...route.intentRoute,
      intentOp: { ...route.intentRoute.intentOp, elements: [{ ...element, ...changed }] }
    }
  })

  it.each<readonly [string, unknown, ReadonlyArray<string>]>([
    ["an extra call", prepared({ calls: [call, { ...call, data: "0x01" }] }), ["calls differ from the request"]],
    ["changed calldata", prepared({ calls: [{ ...call, data: "0xabce" }] }), ["calls differ from the request"]],
    ["no calls", prepared({ calls: [] }), ["calls differ from the request"]],
    ["another account", prepared({ calls: [call], hca: elsewhere }), [
      `sponsor ${elsewhere}`,
      `recipient ${elsewhere}`
    ]],
    ["funding", withElement({ idsAndAmounts: [[1, 1]] }), ["not a single-chain, unfunded IntentExecutor route"]],
    [
      "another chain",
      withElement({ mandate: { ...element?.mandate, destinationChainId: BigInt(1) } }),
      ["chain"]
    ],
    [
      "a refund over the cap",
      prepared({ calls: [call], refund: { ...refund, amount: BigInt(100_000_001) } }),
      ["refund amount 100000001 > 100000000"]
    ],
    [
      "a refund in another token",
      prepared({ calls: [call], refund: { ...refund, token: elsewhere } }),
      [`refund token ${elsewhere}`]
    ],
    [
      "a fee approval to another spender",
      prepared({ calls: [feeApproval(elsewhere, refund.amount), call], refund }),
      ["calls differ from the request"]
    ],
    ["an unknown shape", { intentRoute: { intentOp: {} } }, ["not a single-chain, unfunded IntentExecutor route"]]
  ])("refuses a route with %s", (_, tampered, violations) => {
    assert.deepStrictEqual(routeViolations(tampered, expected), violations)
  })

  it("refuses signing messages that differ from the route", () => {
    const other = message([{ ...call, data: "0x01" }])

    const violations = routeViolations(prepared({ calls: paid, refund }), {
      ...expected,
      messages: { origin: [other], destination: other }
    })

    assert.deepStrictEqual(violations, ["the signing payload differs from the route"])
  })
})

describe("checkRoute", () => {
  it("fails HcaRouteRejected for an owner route that differs from the request", () => {
    const result = checkRoute(prepared({ calls: [] }), { request, contracts, feeToken: usdc })

    assert.isTrue(Result.isFailure(result))
    if (Result.isFailure(result)) {
      assert.strictEqual(result.failure.reason._tag, "HcaRouteRejected")
      assert.deepStrictEqual(Reflect.get(result.failure.reason, "violations"), ["calls differ from the request"])
    }
  })

  it("holds an owner route to `maxRefund`", () => {
    const result = checkRoute(prepared({ calls: [call], refund }), {
      request,
      contracts,
      feeToken: usdc,
      maxRefund: { exchangeRate: BigInt(1) }
    })

    assert.deepStrictEqual(
      Result.isFailure(result) ? Reflect.get(result.failure.reason, "violations") : [],
      ["exchange rate 1000000000 > 1"]
    )
  })

  // The validator bounds a session's calls on chain; only its refund is checked here, against its caps.
  it("checks only the refund of a session route, against the session's caps", () => {
    const over = checkRoute(prepared({ calls: [], refund }), {
      request: { ...request, session },
      contracts,
      feeToken: usdc
    })
    const within = checkRoute(prepared({ calls: [], refund: { ...refund, gasOverhead: BigInt(40_000) } }), {
      request: { ...request, session },
      contracts,
      feeToken: usdc
    })

    assert.deepStrictEqual(
      Result.isFailure(over) ? Reflect.get(over.failure.reason, "violations") : [],
      ["gas overhead 50000 > 40000"]
    )
    assert.isTrue(Result.isSuccess(within))
  })
})

describe("routeFee and routeRefund", () => {
  // (gas limit 450k + 2 × 50k overhead) × 1 gwei × 1e9 / 1e18 = 550 000 units, capped at the signed 300 000.
  it("prices an execution's refund from the route, at most its cap and at least the quoted spend", () => {
    const fee = routeFee(prepared({ calls: [call], refund, gasPrice: BigInt(1_000_000_000), spent: BigInt(10) }), {
      chainId,
      gasLimit: BigInt(450_000)
    })
    const uncapped = routeFee(
      prepared({ calls: [call], refund: { ...refund, amount: BigInt(600_000) }, gasPrice: BigInt(1_000_000_000) }),
      { chainId, gasLimit: BigInt(450_000) }
    )
    const spent = routeFee(prepared({ calls: [call], refund, spent: BigInt(900_000) }), {
      chainId,
      gasLimit: BigInt(450_000)
    })

    assert.strictEqual(fee?.amount, BigInt(300_000))
    assert.strictEqual(uncapped?.amount, BigInt(550_000))
    assert.strictEqual(spent?.amount, BigInt(900_000))
  })

  it("reads the refund a route is signed with, and none for a sponsored route", () => {
    assert.deepStrictEqual(routeRefund(prepared({ calls: [call], refund })), refund)
    assert.isUndefined(routeRefund(prepared({ calls: [call] })))
  })

  it("names each cap a refund exceeds", () => {
    const violations = refundViolations({ ...refund, token: elsewhere, exchangeRate: BigInt(3) }, {
      token: usdc,
      maxExchangeRate: BigInt(2),
      maxGasOverhead: BigInt(1),
      maxAmount: BigInt(1)
    })

    assert.deepStrictEqual(violations, [
      `refund token ${elsewhere}`,
      "exchange rate 3 > 2",
      "gas overhead 50000 > 1",
      "refund amount 300000 > 1"
    ])
  })
})
