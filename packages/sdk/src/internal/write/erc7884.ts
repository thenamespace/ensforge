import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import { type Address, encodeFunctionData, type Hex, isAddress, isAddressEqual, isHex } from "viem"
import { getCode, signTypedData } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as WalletError from "../../WalletError.ts"
import { fromViem } from "../errors/fromViem.ts"
import { type Revert, revertOf } from "../errors/revert.ts"
import { call } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Signer } from "./signer.ts"

/**
 * Where an ERC-7884 resolver takes a write: through its gateway (`Offchain`, the step to plan), on a contract of
 * another chain (`Onchain`), or itself (`Unhandled`: send the call as a transaction).
 *
 * @internal
 */
export type OperationHandler =
  | { readonly _tag: "Offchain"; readonly write: Plan.OffchainWrite }
  | { readonly _tag: "Onchain"; readonly chainId: bigint; readonly contract: Address }
  | { readonly _tag: "Unhandled" }

const isStruct = (u: unknown): u is Readonly<Record<string, unknown>> => Predicate.isObject(u)

/**
 * The handler an `OperationHandledOffchain` or `OperationHandledOnchain` revert names, or `undefined` for any other
 * revert. The gateway URL loses its CCIP-Read suffix: writes are POSTed to the URL without `/{sender}/{data}.json`, as
 * Blockful's client does.
 *
 * @internal
 */
export const handlerOfRevert = (revert: Revert): OperationHandler | undefined => {
  const [first, second, third] = revert.args ?? []
  if (revert.errorName === "OperationHandledOnchain" && Predicate.isBigInt(first) && Predicate.isString(second)) {
    return isAddress(second) ? { _tag: "Onchain", chainId: first, contract: second } : undefined
  }
  if (revert.errorName !== "OperationHandledOffchain" || !isStruct(first) || !isStruct(third)) return undefined

  const { name, version, chainId, verifyingContract } = first
  const { data, sender, expirationTimestamp } = third
  if (
    !Predicate.isString(name) || !Predicate.isString(version) || !Predicate.isBigInt(chainId)
    || !Predicate.isString(verifyingContract) || !isAddress(verifyingContract) || !Predicate.isString(second)
    || !isHex(data) || !Predicate.isString(sender) || !isAddress(sender) || !Predicate.isBigInt(expirationTimestamp)
  ) {
    return undefined
  }

  return {
    _tag: "Offchain",
    write: {
      url: second.replace("/{sender}/{data}.json", ""),
      domain: { name, version, chainId, verifyingContract },
      message: { data, sender, expirationTimestamp }
    }
  }
}

/**
 * Asks `resolver` where it takes resolver call `data` (`getOperationHandler`), with CCIP-Read off so the answer is
 * the revert itself. A resolver without ERC-7884 (`FunctionNotSupported`, or any other revert) handles it itself.
 *
 * **Details**
 *
 * The signature is over what the resolver answers, and whoever controls the resolver writes the answer. So a gateway
 * write must be for the resolver and the call that were asked about: otherwise the resolver of one name could have the
 * signer sign a change to another name on another resolver. It fails with `ResolverOffchain`.
 *
 * @internal
 */
export const operationHandler = (
  reader: Reader,
  resolver: Address,
  data: Hex
): Effect.Effect<OperationHandler, EnsforgeError.EnsforgeError> => {
  const request = encodeFunctionData({
    abi: Abis.shared.operationRouter,
    functionName: "getOperationHandler",
    args: [data]
  })
  // A resolver that answers from its fallback names its own calldata, the request, which still carries the call.
  const isAskedFor = ({ domain, message }: Plan.OffchainWrite) =>
    isAddressEqual(domain.verifyingContract, resolver)
    && [data, request].some((asked) => asked.toLowerCase() === message.data.toLowerCase())

  return call(reader, { to: resolver, data: request, ccipRead: false }).pipe(
    Effect.as<OperationHandler>({ _tag: "Unhandled" }),
    Effect.catch((failure) => {
      const error = fromViem(failure.cause, { ...reader.context, contract: resolver })
      const revert = revertOf(error)
      if (revert === undefined) return Effect.fail(error)

      const handler = handlerOfRevert(revert) ?? { _tag: "Unhandled" as const }
      if (handler._tag === "Offchain" && !isAskedFor(handler.write)) {
        return Effect.fail(
          new ResolverError.ResolverError({
            reason: new ResolverError.ResolverOffchain({
              storage: "gateway",
              detail: "it asked to sign a write for another contract or another call than this one"
            }),
            ...reader.context,
            contract: resolver
          })
        )
      }

      return Effect.succeed<OperationHandler>(handler)
    })
  )
}

/**
 * Fails with `OffchainSignerUnsupported` when one of `steps` is off-chain and the signer is a contract account.
 *
 * **Details**
 *
 * ERC-7884 leaves verification to the gateway, and the gateways recover the signer with `ecrecover` (Blockful's
 * `SignatureRecover`, and the devnet's), never asking the account through ERC-1271. A contract account's
 * signature, such as a Safe's `SafeMessage` signatures, never recovers to it, so the send fails before any step is
 * signed or sent. An EIP-7702 account has delegation code and still signs with its key.
 *
 * @internal
 */
export const checkOffchainSigner = Effect.fnUntraced(function*(
  reader: Reader,
  signer: Signer,
  steps: ReadonlyArray<Plan.Step>,
  context: EnsforgeError.Context
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const step = steps.find((candidate) => candidate.offchain !== undefined)
  if (step === undefined) return

  const code = yield* Effect.tryPromise({
    try: () => getCode(reader.client, { address: signer.address }),
    catch: (error) => fromViem(error, context)
  })
  // An EIP-7702 delegation designator: `0xef0100` and the delegate's address.
  if (code === undefined || code === "0x" || code.startsWith("0xef0100")) return

  return yield* new WalletError.WalletError({
    reason: new WalletError.OffchainSignerUnsupported({
      detail:
        `step "${step.description}" is signed for the resolver's gateway, and ${signer.address} is a contract account`
    }),
    ...context,
    step: step.id
  })
})

/**
 * Sends an off-chain step: asks the resolver for a fresh message, so it never expires before it is signed, has the
 * signer sign it over the resolver's domain (EIP-712), and POSTs it to the gateway. A resolver that no longer hands
 * the write to a gateway makes the plan stale; a gateway that answers anything but 2xx fails with
 * `OffchainWriteFailed`, its status and message.
 *
 * @internal
 */
export const sendOffchainWrite = Effect.fnUntraced(function*(
  reader: Reader,
  signer: Signer,
  step: Plan.Step,
  write: Plan.OffchainWrite
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const context = { ...reader.context, account: signer.address, contract: write.domain.verifyingContract }
  const handler = yield* operationHandler(reader, write.domain.verifyingContract, write.message.data)
  if (handler._tag !== "Offchain") {
    return yield* new PlanError.PlanError({
      reason: new PlanError.PlanStale({
        detail: `the resolver no longer takes "${step.description}" through its gateway`
      }),
      ...context,
      step: step.id
    })
  }

  const { domain, message, url } = handler.write
  const signature = yield* Effect.tryPromise({
    try: () =>
      signTypedData(signer.wallet, {
        account: signer.account,
        domain,
        types: {
          Message: [
            { name: "data", type: "bytes" },
            { name: "sender", type: "address" },
            { name: "expirationTimestamp", type: "uint256" }
          ]
        },
        primaryType: "Message",
        message
      }),
    catch: (error) => fromViem(error, context)
  })

  const failed = (status: number | undefined, detail: string | undefined, cause?: unknown) =>
    new ResolverError.ResolverError({
      reason: new ResolverError.OffchainWriteFailed({ url, status, detail, cause }),
      ...context,
      step: step.id
    })
  // bigints go as decimal strings, as Blockful's client sends them.
  const body = JSON.stringify(
    { data: message.data, sender: message.sender, signature: { domain, message, signature } },
    (_, value: unknown) => Predicate.isBigInt(value) ? value.toString() : value
  )
  const response = yield* Effect.tryPromise({
    try: (signal) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal }),
    catch: (cause) => failed(undefined, "the gateway did not answer", cause)
  })
  if (response.ok) return

  // Gateways answer `{ message }` or `{ error }`.
  const answer: unknown = yield* Effect.tryPromise(() => response.json()).pipe(Effect.orElseSucceed(() => undefined))
  const said = isStruct(answer) ? answer["message"] ?? answer["error"] : undefined

  return yield* failed(response.status, Predicate.isString(said) ? `the gateway said: ${said}` : undefined)
})
