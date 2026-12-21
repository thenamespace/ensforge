import * as Abis from "@ensforge/contracts/Abis"
import * as Clock from "effect/Clock"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { encodeAbiParameters, encodeFunctionData, type Hex, http, isHex, padHex } from "viem"
import {
  createBundlerClient,
  createPaymasterClient,
  entryPoint07Abi,
  getUserOperationHash,
  type SmartAccount,
  toSmartAccount,
  UserOperationReceiptNotFoundError
} from "viem/account-abstraction"
import { readContract, signMessage } from "viem/actions"

import type * as Ensforge from "../../../Ensforge.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaExecutor from "../../../HcaExecutor.ts"
import * as WalletError from "../../../WalletError.ts"
import type * as Write from "../../../Write.ts"
import { deployCall } from "../calls.ts"
import { type HcaContracts, requireHca } from "../deployment.ts"
import { make } from "./make.ts"

/**
 * What `bundler` takes, and what `pimlico` maps its options to.
 *
 * @internal
 */
export interface Options {
  readonly url: string
  readonly paymaster?: string | undefined
  readonly paymasterContext?: Readonly<Record<string, unknown>> | undefined
  readonly id?: string | undefined
  /** Milliseconds a UserOperation may stay pending. */
  readonly timeout?: number | undefined
  /** `"pimlico"` asks the bundler for gas prices (`pimlico_getUserOperationGasPrice`); otherwise the chain's. */
  readonly gasPrice?: "chain" | "pimlico" | undefined
}

/**
 * How long a UserOperation may stay pending before the write fails with `HcaExecutionTimeout`: bundlers can keep an
 * operation they cannot land forever.
 *
 * @internal
 */
export const defaultTimeout = 180_000

// A well-formed signature that is not the owner's, for gas estimation only.
const stubSignature: Hex = `0x${"11".repeat(32)}${"22".repeat(32)}1b`

// ERC-7579 batch call mode: the calls are ABI-encoded executions run in order.
const batchMode = padHex("0x01", { size: 32, dir: "right" })

// Errors the paymaster client raised. A bundler's error prints the UserOperation, `paymaster…` fields included, so
// its message cannot tell the two apart.
class PaymasterRejection extends Data.TaggedError("PaymasterRejection")<{ readonly cause: unknown }> {}

const isPaymasterRejection = (error: unknown): boolean => {
  for (let current = error; Predicate.isObject(current); current = (current as { readonly cause?: unknown }).cause) {
    if (current instanceof PaymasterRejection) return true
  }

  return false
}

const detailOf = (cause: unknown): string =>
  Predicate.hasProperty(cause, "shortMessage") && Predicate.isString(cause.shortMessage)
    ? cause.shortMessage
    : String(cause)

// The HCA as a viem smart account whose UserOperations the owner signs with `personal_sign` over their hash: the
// validator accepts it. viem's smart account API takes Promise callbacks.
const hcaAccount = (
  request: HcaExecutor.HcaExecutor.Request,
  context: Write.Write.Via.Context,
  contracts: HcaContracts,
  wallet: Ensforge.ViemClient
): Promise<SmartAccount> => {
  const factory = deployCall(contracts, request.owner)

  return toSmartAccount({
    // viem's smart account client type cannot express a public client with any account.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    client: context.publicClient as Parameters<typeof toSmartAccount>[0]["client"],
    entryPoint: { address: contracts.entryPoint, abi: entryPoint07Abi, version: "0.7" },
    getAddress: () => Promise.resolve(request.hca),
    getFactoryArgs: () => Promise.resolve({ factory: factory.to, factoryData: factory.data }),
    // Key 0 selects the account's fixed validator.
    getNonce: () =>
      readContract(context.publicClient, {
        address: contracts.entryPoint,
        abi: entryPoint07Abi,
        functionName: "getNonce",
        args: [request.hca, BigInt(0)]
      }),
    encodeCalls: (calls) =>
      Promise.resolve(encodeFunctionData({
        abi: Abis.v2.standaloneSingleOwnerHca,
        functionName: "execute",
        args: [
          batchMode,
          encodeAbiParameters(
            [{
              type: "tuple[]",
              components: [
                { name: "target", type: "address" },
                { name: "value", type: "uint256" },
                { name: "callData", type: "bytes" }
              ]
            }],
            [calls.map((call) => ({ target: call.to, value: call.value ?? BigInt(0), callData: call.data ?? "0x" }))]
          )
        ]
      })),
    getStubSignature: () => Promise.resolve(stubSignature),
    signMessage: () => Promise.reject(new Error("an HCA UserOperation account signs UserOperations only")),
    signTypedData: () => Promise.reject(new Error("an HCA UserOperation account signs UserOperations only")),
    signUserOperation: (operation) =>
      signMessage(wallet, {
        account: wallet.account ?? request.owner,
        message: {
          raw: getUserOperationHash({
            userOperation: { ...operation, sender: request.hca },
            entryPointAddress: contracts.entryPoint,
            entryPointVersion: "0.7",
            chainId: context.chainId
          })
        }
      })
  })
}

/**
 * Runs HCA executions as owner-signed ERC-4337 UserOperations on EntryPoint v0.7, through `options.url`, sponsored by
 * the ERC-7677 paymaster at `options.paymaster` when given. The first operation deploys the HCA through its factory.
 *
 * @internal
 */
export const members = (options: Options) => {
  const id = options.id ?? "bundler"
  const timeout = options.timeout ?? defaultTimeout
  // When each UserOperation was first seen pending, by hash; a resumed plan starts its wait afresh.
  const pendingSince = new Map<string, number>()
  const paymasterClient = options.paymaster === undefined
    ? undefined
    : createPaymasterClient({ transport: http(options.paymaster) })
  const paymaster = paymasterClient && {
    getPaymasterStubData: (parameters: Parameters<typeof paymasterClient.getPaymasterStubData>[0]) =>
      paymasterClient.getPaymasterStubData(parameters).catch((cause) =>
        Promise.reject(new PaymasterRejection({ cause }))
      ),
    getPaymasterData: (parameters: Parameters<typeof paymasterClient.getPaymasterData>[0]) =>
      paymasterClient.getPaymasterData(parameters).catch((cause) => Promise.reject(new PaymasterRejection({ cause })))
  }
  const clientFor = (context: Write.Write.Via.Context) =>
    createBundlerClient({
      client: context.publicClient,
      transport: http(options.url),
      ...(paymaster === undefined ? {} : {
        paymaster,
        ...(options.paymasterContext === undefined ? {} : { paymasterContext: options.paymasterContext })
      }),
      ...(options.gasPrice === "pimlico"
        ? {
          userOperation: {
            estimateFeesPerGas: ({ bundlerClient }) =>
              bundlerClient.request<{
                Method: "pimlico_getUserOperationGasPrice"
                Parameters: []
                ReturnType: { readonly fast: { readonly maxFeePerGas: Hex; readonly maxPriorityFeePerGas: Hex } }
              }>({ method: "pimlico_getUserOperationGasPrice", params: [] }).then(({ fast }) => ({
                maxFeePerGas: BigInt(fast.maxFeePerGas),
                maxPriorityFeePerGas: BigInt(fast.maxPriorityFeePerGas)
              }))
          }
        }
        : {})
    })
  const failure = (reason: HcaError.HcaError["reason"], chainId: number) => new HcaError.HcaError({ reason, chainId })

  return {
    id,
    capabilities: { sessions: false, sponsorship: paymaster !== undefined, deploys: true },
    send: Effect.fnUntraced(function*(
      request: HcaExecutor.HcaExecutor.Request,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) {
      if (request.session !== undefined) {
        return yield* failure(
          new HcaError.HcaExecutorUnsupported({ needs: ["sessions"], executors: [id] }),
          context.chainId
        )
      }

      const wallet = context.walletClient
      if (wallet === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.WalletNotConfigured({}),
          chainId: context.chainId
        })
      }

      const contracts = yield* Effect.fromResult(requireHca(ens, context.chainId))

      return yield* Effect.tryPromise({
        try: () =>
          hcaAccount(request, context, contracts, wallet).then((account) =>
            clientFor(context).sendUserOperation({
              account,
              calls: request.calls.map(({ to, data, value }) => ({ to, data, value }))
            })
          ),
        catch: (cause) =>
          failure(
            isPaymasterRejection(cause)
              ? new HcaError.HcaPaymasterRejected({ detail: detailOf(cause), cause })
              : new HcaError.HcaBundlerRejected({ detail: detailOf(cause), cause }),
            context.chainId
          )
      })
    }),
    status: Effect.fnUntraced(function*(reference: string, context: Write.Write.Via.Context) {
      if (!isHex(reference)) {
        return yield* failure(
          new HcaError.HcaExecutionFailed({ executor: id, detail: `${reference} is not a UserOperation hash` }),
          context.chainId
        )
      }

      // A receipt the bundler does not know yet is a pending operation.
      const receipt = yield* Effect.tryPromise({
        try: () =>
          clientFor(context).getUserOperationReceipt({ hash: reference }).catch((cause) =>
            cause instanceof UserOperationReceiptNotFoundError ? undefined : Promise.reject(cause)
          ),
        catch: (cause) => failure(new HcaError.HcaBundlerRejected({ detail: detailOf(cause), cause }), context.chainId)
      })
      const now = yield* Clock.currentTimeMillis
      if (receipt === undefined) {
        const since = pendingSince.get(reference) ?? now
        pendingSince.set(reference, since)
        if (now - since < timeout) return { status: "pending" } as const

        pendingSince.delete(reference)

        return yield* failure(new HcaError.HcaExecutionTimeout({ executor: id, reference }), context.chainId)
      }

      pendingSince.delete(reference)
      const hash = receipt.receipt.transactionHash

      return receipt.success
        ? { status: "success", hashes: [hash] } as const
        : { status: "failed", reason: receipt.reason ?? "the UserOperation reverted", hashes: [hash] } as const
    })
  }
}

/**
 * The executor `HcaExecutor.bundler` makes from `members`.
 *
 * @internal
 */
export const bundler = (options: Options): HcaExecutor.HcaExecutor<never> =>
  // Its failures, `HcaError` and `WalletError`, are among every routed send's already (`Hca.route`, `Write.send`).
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  make<HcaError.HcaError | WalletError.WalletError>(members(options)) as HcaExecutor.HcaExecutor<never>
