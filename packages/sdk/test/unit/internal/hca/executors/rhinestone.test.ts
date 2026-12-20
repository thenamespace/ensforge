import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments, HcaSession as SessionTerms } from "@ensforge/contracts"
import type { Write } from "@ensforge/sdk"
import {
  accountConfig,
  feeTokenOf,
  intentStatus,
  intentTransaction,
  ownerAccountOf,
  requireDerived
} from "@ensforge/sdk/internal/hca/executors/rhinestone"
import { quoteFees, quoteGasLimit } from "@ensforge/sdk/internal/hca/executors/rhinestoneQuote"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import {
  concat,
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  getAbiItem,
  http,
  toFunctionSelector,
  zeroAddress,
  zeroHash
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { sepolia } from "viem/chains"

import {
  call,
  chainId,
  contracts,
  elsewhere,
  hca,
  prepared,
  refund,
  request,
  session,
  usdc
} from "./rhinestone.fixture.ts"

const ownerAccount = privateKeyToAccount(`0x${Str.repeat(32)("22")}`)
const sessionSigner = privateKeyToAccount(`0x${Str.repeat(32)("33")}`)
// The wallets are never asked anything: the executor only reads their accounts.
const transport = http("http://127.0.0.1:1")
const context = (walletClient: Write.Write.Via.Context["walletClient"]): Write.Write.Via.Context => ({
  chainId,
  account: ownerAccount.address,
  publicClient: createPublicClient({ chain: sepolia, transport }),
  walletClient
})

const reasonOf = <A>(result: Result.Result<A, { readonly reason: { readonly _tag: string } }>) =>
  Result.isFailure(result) ? result.failure.reason._tag : "success"

describe("rhinestone: the request the SDK gets", () => {
  // H2: the ENS patch packs the session's nonce and terms into the proof the validator checks on every intent.
  it("enables a session with the owner's prefixed approval, its digests per chain, its nonce and its terms", () => {
    const transaction = intentTransaction({ sessionSigner }, { ...request, session }, {
      chain: sepolia,
      feeToken: usdc
    })

    assert.deepStrictEqual(Result.getOrUndefined(transaction), {
      chain: sepolia,
      calls: [call],
      sponsored: false,
      feeAsset: usdc,
      signers: {
        type: "experimental_session",
        verifyExecutions: true,
        session: {
          chain: sepolia,
          account: hca,
          salt: SessionTerms.salt({ ...session.terms, validUntil: BigInt(session.terms.validUntil) }),
          owners: { type: "ecdsa", accounts: [sessionSigner] }
        },
        enableData: {
          userSignature: concat([zeroAddress, session.ownerSignature]),
          hashesAndChainIds: [
            { chainId: BigInt(chainId), sessionDigest: zeroHash },
            { chainId: BigInt(1), sessionDigest: `0x${Str.repeat(32)("01")}` }
          ],
          sessionToEnableIndex: 0,
          hcaSessionNonce: BigInt(3),
          hcaSessionConfig: {
            sessionKey: session.sessionKey,
            validUntil: 4_000_000_000,
            resolver: elsewhere,
            refundToken: usdc,
            maxRefundExchangeRate: BigInt(2_000_000_000),
            maxRefundGasOverhead: 40_000,
            maxRefundAmount: BigInt(1_000_000)
          }
        }
      }
    })
  })

  // M32: fees are paid by the HCA unless the app asks for sponsorship.
  it("pays fees in the fee token by default, and names none when sponsored", () => {
    const paid = Result.getOrUndefined(intentTransaction({}, request, { chain: sepolia, feeToken: usdc }))
    const sponsored = Result.getOrUndefined(
      intentTransaction({ sponsored: true }, request, { chain: sepolia, feeToken: usdc })
    )

    assert.deepInclude(paid, { sponsored: false, feeAsset: usdc })
    assert.deepInclude(sponsored, { sponsored: true })
    assert.notProperty(sponsored, "feeAsset")
    assert.notProperty(sponsored, "signers")
  })

  it("declares the funds a leading permit pulls into the HCA", () => {
    const permit = {
      to: usdc,
      value: BigInt(0),
      data: encodeFunctionData({
        abi: Abis.shared.erc2612,
        functionName: "permit",
        args: [ownerAccount.address, hca, BigInt(5), BigInt(1), 27, zeroHash, zeroHash]
      })
    }

    const transaction = Result.getOrUndefined(
      intentTransaction({}, { ...request, calls: [permit, call] }, { chain: sepolia, feeToken: usdc })
    )

    assert.deepInclude(transaction, { auxiliaryFunds: { [chainId]: { [usdc]: BigInt(5) } }, sourceAssets: [usdc] })
  })

  it("refuses a session without a session signer", () => {
    const result = intentTransaction({}, { ...request, session }, { chain: sepolia, feeToken: usdc })

    assert.strictEqual(reasonOf(result), "HcaExecutorUnsupported")
  })

  it("pays in the session's refund token, the deployment's USDC otherwise, and refuses another token for a session", () => {
    assert.deepStrictEqual(Result.getOrUndefined(feeTokenOf({}, { ...request, session }, undefined)), usdc)
    assert.deepStrictEqual(Result.getOrUndefined(feeTokenOf({}, request, usdc)), usdc)
    assert.strictEqual(reasonOf(feeTokenOf({}, request, undefined)), "HcaExecutorUnsupported")
    assert.strictEqual(
      reasonOf(feeTokenOf({ feeToken: elsewhere }, { ...request, session }, usdc)),
      "HcaActionNotAllowed"
    )
  })

  it("derives the owner's standalone HCA through the HCA's own proxy factory, naming a deployed one", () => {
    const owners = { type: "ecdsa", accounts: [ownerAccount], module: contracts.validator }
    const account = {
      type: "hca",
      version: "ens-standalone-1.1.0",
      factory: contracts.factory,
      implementation: contracts.implementation,
      validator: contracts.validator,
      verifiableFactory: Deployments.sepolia.v2.verifiableFactories.hcas.address,
      proxyLogic: Deployments.sepolia.v2.verifiableFactories.hcas.proxyLogic,
      userSalt: BigInt(0)
    }
    const sessions = { enabled: true, module: contracts.validator }

    assert.deepStrictEqual(accountConfig(contracts, { ...request, deployed: false }, ownerAccount), {
      account,
      owners,
      experimental_sessions: sessions
    })
    assert.deepStrictEqual(accountConfig(contracts, request, ownerAccount), {
      initData: { address: hca },
      account,
      owners,
      experimental_sessions: sessions
    })
  })

  // D7: a stock SDK has no standalone HCA account and derives another address.
  it("refuses an SDK that derives another account", () => {
    assert.strictEqual(reasonOf(requireDerived(request, elsewhere)), "HcaSdkUnsupported")
    assert.isTrue(Result.isSuccess(requireDerived(request, hca)))
  })
})

describe("rhinestone: the owner's account (M31)", () => {
  it("signs as the wallet's own account, as a browser wallet's through the wallet, or as `ownerAccount`", () => {
    const local = ownerAccountOf({}, context(createWalletClient({ account: ownerAccount, chain: sepolia, transport })))
    const browser = ownerAccountOf(
      {},
      context(createWalletClient({ account: ownerAccount.address, chain: sepolia, transport }))
    )
    const given = ownerAccountOf({ ownerAccount: sessionSigner }, context(undefined))

    assert.strictEqual(local, ownerAccount)
    assert.include(browser, { address: ownerAccount.address, type: "local" })
    assert.isFunction(browser?.signTypedData)
    assert.strictEqual(given, sessionSigner)
    assert.isUndefined(ownerAccountOf({}, context(undefined)))
  })
})

describe("rhinestone: status and quotes", () => {
  it.each(
    [
      ["a filled intent", { status: "COMPLETED", fill: { hash: zeroHash } }, { status: "success", hashes: [zeroHash] }],
      ["a failed intent", { status: "FAILED" }, { status: "failed", reason: "the intent is failed" }],
      ["an expired intent", { status: "EXPIRED" }, { status: "failed", reason: "the intent is expired" }],
      ["an intent in flight", { status: "PRECONFIRMED" }, { status: "pending" }]
    ] as const
  )("reports %s", (_, intent, expected) => {
    assert.deepStrictEqual(intentStatus(intent), expected)
  })

  it("prices gas for the HCA's deployment, registrations and proxy deployments", () => {
    const v2 = Deployments.sepolia.v2
    const selector = toFunctionSelector(getAbiItem({ abi: Abis.v2.ethRegistrar, name: "register" }))
    const register = { to: v2.contracts.ethRegistrar, data: concat([selector, zeroHash]), value: BigInt(0) }

    assert.strictEqual(quoteGasLimit(request, v2), BigInt(450_000))
    assert.strictEqual(quoteGasLimit({ ...request, deployed: false }, v2), BigInt(750_000))
    assert.strictEqual(quoteGasLimit({ ...request, calls: [register, call] }, v2), BigInt(1_250_000))
  })

  it("quotes the route's refund, or nothing when sponsored", () => {
    const route = prepared({ calls: [call], refund, gasPrice: BigInt(1_000_000_000) })
    const input = { chainId, gasLimit: BigInt(450_000), feeToken: usdc }

    assert.deepStrictEqual(quoteFees(route, { ...input, sponsored: false }), [
      { kind: "execution", token: usdc, amount: BigInt(300_000), maximum: BigInt(300_000), sponsored: false }
    ])
    assert.deepStrictEqual(quoteFees(route, { ...input, sponsored: true }), [
      { kind: "execution", token: usdc, amount: BigInt(0), maximum: BigInt(0), sponsored: true }
    ])
  })
})
