import { Deployments } from "@ensforge/contracts"
import { type HcaExecutor, HcaSession, type Plan } from "@ensforge/sdk"
import type { HcaContracts } from "@ensforge/sdk/internal/hca/deployment"
import * as Str from "effect/String"
import { type Address, encodeFunctionData, erc20Abi, pad, zeroAddress, zeroHash } from "viem"

// Data as Rhinestone's orchestrator answers `prepareTransaction` on Sepolia: a single-chain, unfunded IntentExecutor
// route, in the shape the ENS app's checks read (recorded from the 1.2 suite, `rhinestone-route.test.ts`).

/** Sepolia, where the recorded routes run. */
export const chainId = 11155111

const v2 = Deployments.sepolia.v2

/** The HCA's contracts on Sepolia, as `requireHca` reads them. */
export const contracts: HcaContracts = {
  factory: v2.hca.standaloneFactory,
  implementation: v2.hca.standaloneImplementation,
  validator: v2.hca.ownerAndSessionValidator,
  upgradeSet: v2.hca.upgradeSet,
  entryPoint: v2.hca.entryPoint,
  intentExecutor: v2.hca.intentExecutor,
  gasRefundPaymaster: v2.hca.gasRefundPaymaster,
  proxyFactory: v2.verifiableFactories.hcas,
  sessionDomain: v2.capabilities.hcaSessionDomain
}

export const usdc: Address = v2.paymentTokens.usdc
export const hca: Address = "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8"
export const owner: Address = `0x${Str.repeat(20)("0a")}`
export const sessionKey: Address = `0x${Str.repeat(20)("0b")}`
export const elsewhere: Address = `0x${Str.repeat(20)("0e")}`

/** The one call the requests run. */
export const call: Plan.Call = { to: owner, data: "0xabcd", value: BigInt(0) }

export const request: HcaExecutor.HcaExecutor.Request = {
  chainId,
  hca,
  owner,
  deployed: true,
  calls: [call],
  description: "test"
}

/** A refund within a session's widest caps. */
export const refund = {
  token: usdc,
  exchangeRate: BigInt(1_000_000_000),
  gasOverhead: BigInt(50_000),
  amount: BigInt(300_000)
}

/** The fee approval an orchestrator puts before the calls. */
export const feeApproval = (spender: Address, amount: bigint): Plan.Call => ({
  to: usdc,
  value: BigInt(0),
  data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] })
})

/** A prepared transaction whose route runs `calls` from `hca`, with `refund` and an optional gas price and spend. */
export const prepared = (options: {
  readonly calls: ReadonlyArray<Plan.Call>
  readonly hca?: Address
  readonly refund?: typeof refund
  readonly gasPrice?: bigint
  readonly spent?: bigint
}) => {
  const account = options.hca ?? hca
  const gasRefund = options.refund === undefined
    ? { token: zeroAddress, exchangeRate: BigInt(0), overhead: BigInt(0) }
    : {
      token: options.refund.token,
      exchangeRate: options.refund.exchangeRate,
      overhead: (options.refund.amount << BigInt(128)) | options.refund.gasOverhead
    }

  return {
    intentRoute: {
      intentOp: {
        sponsor: account,
        nonce: BigInt(9),
        elements: [{
          chainId: BigInt(chainId),
          idsAndAmounts: [],
          spendTokens: [],
          mandate: {
            recipient: account,
            destinationChainId: BigInt(chainId),
            tokenOut: [],
            preClaimOps: { vt: zeroHash, ops: [] },
            destinationOps: { vt: pad("0x0201", { dir: "right" }), ops: options.calls },
            qualifier: {
              settlementContext: {
                settlementLayer: "INTENT_EXECUTOR",
                fundingMethod: "NO_FUNDING",
                using7579: true,
                gasRefund
              }
            }
          }
        }],
        ...(options.gasPrice === undefined
          ? {}
          : { signedMetadata: { gasPrices: { [String(chainId)]: String(options.gasPrice) } } })
      },
      ...(options.spent === undefined || options.refund === undefined ? {} : {
        intentCost: {
          tokensSpent: {
            [String(chainId)]: { [Str.toLowerCase(options.refund.token)]: { unlocked: String(options.spent) } }
          }
        }
      })
    }
  }
}

/** A session on `hca` whose caps admit `refund` except its gas overhead (40k). */
export const session = new HcaSession.Session({
  chainId,
  hca,
  owner,
  sessionKey,
  terms: new HcaSession.Terms({
    validUntil: 4_000_000_000,
    sessionNonce: BigInt(3),
    resolver: elsewhere,
    refundToken: usdc,
    maxRefundExchangeRate: BigInt(2_000_000_000),
    maxRefundGasOverhead: BigInt(40_000),
    maxRefundAmount: BigInt(1_000_000)
  }),
  chains: [{ chainId, sessionDigest: zeroHash }, { chainId: 1, sessionDigest: `0x${Str.repeat(32)("01")}` }],
  permissionId: zeroHash,
  sessionDigest: zeroHash,
  ownerSignature: `0x${Str.repeat(65)("cd")}`,
  signingDomain: "hca"
})
