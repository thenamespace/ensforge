import * as Abis from "@ensforge/contracts/Abis"
import * as HcaSessionTerms from "@ensforge/contracts/HcaSession"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import {
  type Account,
  type Address,
  type Chain,
  concat,
  decodeFunctionData,
  isAddressEqual,
  type SignTypedDataParameters,
  zeroAddress
} from "viem"
import { toAccount } from "viem/accounts"
import { signMessage, signTypedData } from "viem/actions"

import type * as Ensforge from "../../../Ensforge.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaExecutor from "../../../HcaExecutor.ts"
import type * as Write from "../../../Write.ts"
import { isEnsforgeError } from "../../errors/ensforgeError.ts"
import { type HcaContracts, requireHca } from "../deployment.ts"
import { make } from "./make.ts"
import { quoteFees, quoteGasLimit } from "./rhinestoneQuote.ts"
import { checkRoute, routeRefund } from "./rhinestoneRoute.ts"

type RhinestoneOptions = HcaExecutor.rhinestone.Options

const executor = "rhinestone"

const fail = (chainId: number, reason: HcaError.Reason): HcaError.HcaError => new HcaError.HcaError({ reason, chainId })

/**
 * The account the SDK derives the HCA for and signs owner intents with (M31): `ownerAccount`, else the wallet's
 * account. Rhinestone signs with the account itself, so a browser wallet's account (`json-rpc`) signs through the
 * wallet client, which asks the wallet.
 *
 * @internal
 */
export const ownerAccountOf = (
  options: Pick<RhinestoneOptions, "ownerAccount">,
  context: Write.Write.Via.Context
): Account | undefined => {
  if (options.ownerAccount !== undefined) return options.ownerAccount
  const walletClient = context.walletClient
  const account = walletClient?.account
  if (walletClient === undefined || account === undefined || account.type === "local") return account

  return toAccount({
    address: account.address,
    signMessage: ({ message }) => signMessage(walletClient, { account, message }),
    signTypedData: (typedData) =>
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- viem's generic typed data and the action's parameters cannot be related
      signTypedData(walletClient, { ...typedData, account } as SignTypedDataParameters),
    signTransaction: () =>
      Promise.reject(fail(
        context.chainId,
        new HcaError.HcaExecutorUnsupported({
          needs: ["send"],
          executors: [executor],
          detail: "Rhinestone intents are signed as messages, not transactions"
        })
      ))
  })
}

/**
 * The account config `createAccount` gets: the owner's standalone HCA (`ens-standalone-1.1.0`) through the HCA's own
 * proxy factory (D4), the owner as its one ECDSA owner, and sessions on the owner-and-session validator. A deployed
 * HCA is named by its address.
 *
 * @internal
 */
export const accountConfig = (
  contracts: HcaContracts,
  request: Pick<HcaExecutor.HcaExecutor.Request, "deployed" | "hca">,
  owner: Account
): Record<string, unknown> => ({
  ...(request.deployed ? { initData: { address: request.hca } } : {}),
  account: {
    type: "hca",
    version: "ens-standalone-1.1.0",
    factory: contracts.factory,
    implementation: contracts.implementation,
    validator: contracts.validator,
    verifiableFactory: contracts.proxyFactory.address,
    proxyLogic: contracts.proxyFactory.proxyLogic,
    userSalt: BigInt(0)
  },
  owners: { type: "ecdsa", accounts: [owner], module: contracts.validator },
  experimental_sessions: { enabled: true, module: contracts.validator }
})

/**
 * The token an unsponsored intent pays in (M32): `feeToken`, else the session's refund token, else the deployment's
 * USDC. A session refunds only in its own token.
 *
 * @internal
 */
export const feeTokenOf = (
  options: Pick<RhinestoneOptions, "feeToken">,
  request: Pick<HcaExecutor.HcaExecutor.Request, "chainId" | "session">,
  usdc: Address | undefined
): Result.Result<Address, HcaError.HcaError> => {
  const { session } = request
  const token = options.feeToken ?? session?.terms.refundToken ?? usdc
  if (token === undefined) {
    return Result.fail(fail(
      request.chainId,
      new HcaError.HcaExecutorUnsupported({
        needs: ["send"],
        executors: [executor],
        detail: "this deployment has no default fee token; pass `feeToken`"
      })
    ))
  }
  if (session !== undefined && !isAddressEqual(token, session.terms.refundToken)) {
    return Result.fail(fail(
      request.chainId,
      new HcaError.HcaActionNotAllowed({ detail: `a session pays fees only in its refund token, not ${token}` })
    ))
  }

  return Result.succeed(token)
}

/**
 * The transaction the SDK prepares for `request`: its calls, the fee terms (`sponsored`, else `feeAsset`), funds a
 * leading permit pulls into the HCA (`auxiliaryFunds`), and for a session the session signer with its `enableData`.
 * H2: `enableData` carries `hcaSessionNonce` and `hcaSessionConfig`, which the ENS patch of the SDK packs into the
 * proof the validator checks on every session-signed intent.
 *
 * @internal
 */
export const intentTransaction = (
  options: Pick<RhinestoneOptions, "sessionSigner" | "sponsored">,
  request: HcaExecutor.HcaExecutor.Request,
  input: { readonly chain: Chain | undefined; readonly feeToken: Address; readonly gasLimit?: bigint | undefined }
): Result.Result<Record<string, unknown>, HcaError.HcaError> => {
  const { session } = request
  const { sessionSigner } = options
  if (session !== undefined && sessionSigner === undefined) {
    return Result.fail(fail(
      request.chainId,
      new HcaError.HcaExecutorUnsupported({
        needs: ["sessions"],
        executors: [executor],
        detail: "session executions need `sessionSigner`"
      })
    ))
  }

  const sponsored = options.sponsored ?? false
  const chainId = input.chain?.id ?? request.chainId
  // Funds the calls pull into the HCA (a permit, then its `transferFrom`), declared so the orchestrator prices an
  // execution the HCA can pay only once they arrive.
  const [opening] = request.calls
  const permit = opening === undefined ? undefined : Result.getSuccess(
    Result.try(() => decodeFunctionData({ abi: Abis.shared.erc2612, data: opening.data }))
  )
  const inflow = opening === undefined || permit?._tag !== "Some" || permit.value.functionName !== "permit"
    ? undefined
    : { token: opening.to, amount: permit.value.args[2] }

  return Result.succeed({
    chain: input.chain,
    ...(inflow === undefined
      ? {}
      : { auxiliaryFunds: { [chainId]: { [inflow.token]: inflow.amount } }, sourceAssets: [inflow.token] }),
    calls: Arr.map(request.calls, (call) => ({ to: call.to, data: call.data, value: call.value })),
    sponsored,
    ...(sponsored ? {} : { feeAsset: input.feeToken }),
    ...(input.gasLimit === undefined ? {} : { gasLimit: input.gasLimit }),
    ...(session === undefined || sessionSigner === undefined ? {} : {
      signers: {
        type: "experimental_session",
        verifyExecutions: true,
        session: {
          chain: input.chain,
          account: session.hca,
          salt: HcaSessionTerms.salt({ ...session.terms, validUntil: BigInt(session.terms.validUntil) }),
          owners: { type: "ecdsa", accounts: [sessionSigner] }
        },
        enableData: {
          // Rhinestone prefixes owner signatures with the validator selector slot.
          userSignature: concat([zeroAddress, session.ownerSignature]),
          hashesAndChainIds: Arr.map(session.chains, (entry) => ({
            chainId: BigInt(entry.chainId),
            sessionDigest: entry.sessionDigest
          })),
          sessionToEnableIndex: 0,
          hcaSessionNonce: session.terms.sessionNonce,
          hcaSessionConfig: {
            sessionKey: session.sessionKey,
            validUntil: session.terms.validUntil,
            resolver: session.terms.resolver,
            refundToken: session.terms.refundToken,
            maxRefundExchangeRate: session.terms.maxRefundExchangeRate,
            maxRefundGasOverhead: Number(session.terms.maxRefundGasOverhead),
            maxRefundAmount: session.terms.maxRefundAmount
          }
        }
      }
    })
  })
}

/**
 * D7: the SDK must derive the HCA itself. A stock SDK has no standalone HCA account and derives another address, which
 * fails with `HcaSdkUnsupported` before anything is prepared or signed.
 *
 * @internal
 */
export const requireDerived = (
  request: Pick<HcaExecutor.HcaExecutor.Request, "chainId" | "hca">,
  derived: Address
): Result.Result<void, HcaError.HcaError> =>
  isAddressEqual(derived, request.hca) ? Result.void : Result.fail(fail(
    request.chainId,
    new HcaError.HcaSdkUnsupported({
      detail: `the SDK derives ${derived} for the owner, not the HCA ${request.hca}; it needs @rhinestone/sdk@1.22.0 `
        + "with the ENS app's patch"
    })
  ))

/**
 * Where an intent is, from the SDK's status: landed once its fill transaction is known, failed when it failed or
 * expired, else pending.
 *
 * @internal
 */
export const intentStatus = (
  intent: Awaited<ReturnType<HcaExecutor.RhinestoneSdk["getIntentStatus"]>>
): Write.Write.Via.Status => {
  const hash = intent.fill?.hash
  if (hash !== undefined) return { status: "success", hashes: [hash] }
  if (intent.status === "FAILED" || intent.status === "EXPIRED") {
    return { status: "failed", reason: `the intent is ${Str.toLowerCase(intent.status)}` }
  }

  return { status: "pending" }
}

/**
 * Runs HCA executions as Rhinestone intents through the app's SDK.
 *
 * @internal
 */
export const rhinestone = (options: RhinestoneOptions): HcaExecutor.HcaExecutor<never> => {
  const sponsored = options.sponsored ?? false
  // The SDK is foreign: its ensforge errors pass through, anything else fails the execution.
  const rejected = (chainId: number) => (cause: unknown): HcaError.HcaError =>
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the route is untyped in executor errors
    (isEnsforgeError(cause) ? cause : fail(
      chainId,
      new HcaError.HcaExecutionFailed({ executor, detail: "the Rhinestone SDK rejected", cause })
    )) as HcaError.HcaError
  const sdk = <A>(chainId: number, f: () => PromiseLike<A>): Effect.Effect<A, HcaError.HcaError> =>
    Effect.tryPromise({ try: () => f(), catch: rejected(chainId) })

  const prepare = Effect.fnUntraced(function*(
    request: HcaExecutor.HcaExecutor.Request,
    context: Write.Write.Via.Context,
    ens: Ensforge.Ensforge,
    gasLimit?: bigint
  ) {
    const { chainId } = request
    const contracts = yield* Effect.fromResult(requireHca(ens, chainId))
    const owner = ownerAccountOf(options, context)
    if (owner === undefined) {
      return yield* fail(
        chainId,
        new HcaError.HcaExecutorUnsupported({
          needs: ["send"],
          executors: [executor],
          detail: "Rhinestone signs as the owner: connect a wallet with an account, or pass `ownerAccount`"
        })
      )
    }
    const feeToken = yield* Effect.fromResult(feeTokenOf(options, request, ens.deployment.v2?.paymentTokens?.usdc))
    const transaction = yield* Effect.fromResult(
      intentTransaction(options, request, { chain: context.publicClient.chain, feeToken, gasLimit })
    )

    const account = yield* sdk(chainId, () => options.sdk.createAccount(accountConfig(contracts, request, owner)))
    const derived = yield* Effect.try({ try: () => account.getAddress(), catch: rejected(chainId) })
    yield* Effect.fromResult(requireDerived(request, derived))
    const prepared = yield* sdk(chainId, () => account.prepareTransaction(transaction))

    return { account, contracts, feeToken, prepared }
  })

  const made = make<HcaError.HcaError>({
    id: executor,
    capabilities: { sessions: true, sponsorship: true, deploys: true },
    send: Effect.fnUntraced(function*(request, context, ens) {
      const { chainId } = request
      const { account, contracts, feeToken, prepared } = yield* prepare(request, context, ens)

      const messages = account.getTransactionMessages === undefined ? undefined : yield* Effect.try({
        try: () => account.getTransactionMessages?.(prepared),
        catch: rejected(chainId)
      })
      yield* Effect.fromResult(
        checkRoute(prepared, { request, contracts, feeToken, maxRefund: options.maxRefund, messages })
      )

      const signed = yield* sdk(chainId, () => account.signTransaction(prepared))
      const { id } = yield* sdk(chainId, () => account.submitTransaction(signed))

      return String(id)
    }),
    status: (reference, context) =>
      Effect.map(sdk(context.chainId, () => options.sdk.getIntentStatus(BigInt(reference))), intentStatus),
    quote: Effect.fnUntraced(function*(request, context, ens) {
      const gasLimit = quoteGasLimit(request, ens.deployment.v2)
      const { feeToken, prepared } = yield* prepare(request, context, ens, gasLimit)

      return quoteFees(prepared, { chainId: request.chainId, gasLimit, sponsored, feeToken })
    }),
    quoteRefund: Effect.fnUntraced(function*(request, context, ens) {
      const { prepared } = yield* prepare(request, context, ens, quoteGasLimit(request, ens.deployment.v2))

      return routeRefund(prepared)
    })
  })

  // Its failures, `HcaError`, are among every routed send's already (`Hca.route`, `Write.send`).
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return made as HcaExecutor.HcaExecutor<never>
}
