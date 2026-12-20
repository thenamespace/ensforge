import { Abis } from "@ensforge/contracts"
import type { HcaSession } from "@ensforge/sdk"
import { HcaExecutor } from "@ensforge/sdk/effect"
import type { Chain, DevnetError } from "devnet/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  concat,
  domainSeparator,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  hashStruct,
  type Hex,
  hexToNumber,
  isHex,
  keccak256,
  numberToHex,
  pad,
  size,
  slice,
  toHex,
  zeroAddress
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

// Rhinestone's orchestrator cannot run on the devnet. This is what it does with a session intent, through the devnet's
// `MockRegistrationIntentExecutor`: the session key signs the IntentExecutor's single-chain digest, and the intent
// carries the first-use 0x05 envelope (`FIXED_SESSION_REFUND_ENABLE_MODE`) with the owner's approval, which the
// deployed HCAOwnerAndSessionValidator checks through the HCA's ERC-1271 `isValidSignature`.

/**
 * The devnet chain the helpers run on: `Devnet.chain(Mainnet, "l1")` or the Sepolia one.
 *
 * @internal
 */
export type HcaChain = Pick<Chain.Handle, "use" | "send" | "chainId"> & {
  readonly ensV2: {
    readonly hca: {
      readonly intentExecutor: { readonly address: Address; readonly abi: Abi }
      readonly standaloneFactory: { readonly address: Address }
      readonly standaloneImplementation: { readonly address: Address }
      readonly ownerAndSessionValidator: { readonly address: Address }
    }
  }
}

/**
 * A gas refund an intent asks for. None by default.
 *
 * @internal
 */
export interface Refund {
  readonly token: Address
  readonly exchangeRate: bigint
  readonly amount: bigint
}

/**
 * An intent's digest and the envelope that authorizes it, without the HCA's default-validator prefix.
 *
 * @internal
 */
export interface Envelope {
  readonly hash: Hex
  readonly data: Hex
}

// IntentExecutor `Type.ERC7579` + `SigMode.ERC1271`: the calls run as one batch.
const mode = pad("0x0201", { dir: "right" })
// The validator's type hashes of `SingleChainOps` and `GasRefund`, and the hash of an empty refund.
const singleChainOpsTypeHash: Hex = "0xbae11135c33effc421d699bbb53d9926a005ed0f2f5eb672c62cbfa943807291"
const gasRefundTypeHash: Hex = "0x0bf04d9dcc5e703a75ba16d19c00f9d87fa30b9a815627102c15624d338eb094"
const noRefundHash: Hex = "0x44db4de84d423abe696e354fc99de162153ee2f8985ab84305061247a78a3be4"

// Every intent of a test run gets its own executor nonce, whichever executor or envelope made it.
let nextNonce = BigInt(1)

/**
 * The 0x05 envelope of `session` for an intent running `calls`, the session key signing the IntentExecutor's digest
 * with EIP-191 (`v + 4` tells the validator so). `ownerSignature` replaces the owner's approval, to forge one.
 *
 * @internal
 */
export const sessionEnvelope = Effect.fnUntraced(function*(
  l1: HcaChain,
  session: HcaSession.Session,
  options: {
    readonly sessionKey: PrivateKeyAccount
    readonly calls: ReadonlyArray<{ readonly to: Address; readonly data: Hex; readonly value?: bigint | undefined }>
    readonly refund?: Refund | undefined
    readonly ownerSignature?: Hex | undefined
    readonly nonce?: bigint | undefined
  }
): Effect.fn.Return<Envelope, DevnetError.DevnetError> {
  const { calls, sessionKey } = options
  const refund = options.refund ?? { token: zeroAddress, exchangeRate: BigInt(0), amount: BigInt(0) }
  const nonce = options.nonce ?? nextNonce++

  const operation = concat([
    "0x0201",
    numberToHex(calls.length, { size: 1 }),
    ...Arr.flatMap(calls, (call) => [call.to, numberToHex(size(call.data), { size: 3 }), call.data])
  ])
  const operationHash = hashStruct({
    types: {
      Op: [{ name: "vt", type: "bytes32" }, { name: "ops", type: "Ops[]" }],
      Ops: [{ name: "to", type: "address" }, { name: "value", type: "uint256" }, { name: "data", type: "bytes" }]
    },
    primaryType: "Op",
    data: {
      vt: mode,
      ops: Arr.map(calls, (call) => ({ to: call.to, value: call.value ?? BigInt(0), data: call.data }))
    }
  })
  const refundHash = refund.token === zeroAddress ? noRefundHash : keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }],
    [gasRefundTypeHash, refund.token, refund.exchangeRate, refund.amount << BigInt(128)]
  ))
  const hash = keccak256(concat([
    "0x1901",
    domainSeparator({
      domain: {
        name: "IntentExecutor",
        version: "v0.0.1",
        chainId: l1.chainId,
        verifyingContract: l1.ensV2.hca.intentExecutor.address
      }
    }),
    keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "bytes32" }, { type: "bytes32" }],
      [singleChainOpsTypeHash, session.hca, nonce, operationHash, refundHash]
    ))
  ]))

  const signed = yield* l1.use(() => sessionKey.signMessage({ message: { raw: hash } }))
  const sessionSignature = concat([slice(signed, 0, 64), toHex(hexToNumber(slice(signed, 64)) + 4)])

  const { terms } = session
  const data = concat([
    encodePacked(
      [
        "bytes1",
        "bytes32",
        "address",
        "uint48",
        "uint96",
        "address",
        "address",
        "uint96",
        "uint48",
        "uint96",
        "uint8",
        "uint8"
      ],
      [
        "0x05",
        session.permissionId,
        session.sessionKey,
        terms.validUntil,
        terms.sessionNonce,
        terms.resolver,
        terms.refundToken,
        terms.maxRefundExchangeRate,
        Number(terms.maxRefundGasOverhead),
        terms.maxRefundAmount,
        0,
        session.chains.length
      ]
    ),
    ...Arr.flatMap(session.chains, ({ chainId, sessionDigest }) => [numberToHex(chainId, { size: 8 }), sessionDigest]),
    options.ownerSignature ?? session.ownerSignature,
    encodePacked(
      ["uint256", "address", "uint96", "uint96", "uint48"],
      [nonce, refund.token, refund.exchangeRate, refund.amount, 0]
    ),
    operation,
    sessionSignature
  ])

  return { hash, data }
})

/**
 * What the validator answers the HCA for `envelope`, as the IntentExecutor asks it: the ERC-1271 magic value
 * `0x1626ba7e`, or the name of the error it reverts with.
 *
 * @internal
 */
export const sessionVerdict = (
  l1: HcaChain,
  session: HcaSession.Session,
  envelope: Envelope
): Effect.Effect<string, DevnetError.DevnetError> =>
  l1.use((client) =>
    client.readContract({
      address: l1.ensV2.hca.ownerAndSessionValidator.address,
      abi: Abis.v2.hcaOwnerAndSessionValidator,
      functionName: "isValidSignatureWithSender",
      args: [l1.ensV2.hca.intentExecutor.address, envelope.hash, envelope.data],
      account: session.hca
    })
  ).pipe(
    Effect.map((magicValue): string => magicValue),
    Effect.catchReason("DevnetError", "ContractReverted", (reason) =>
      Effect.succeed(reason.errorName ?? "no revert data"))
  )

/**
 * An HCA executor that runs session executions as Rhinestone would, through the devnet's intent executor: it deploys
 * an undeployed HCA through the factory (intents deploy on first use, and `deploy` is permissionless), then calls
 * `executeWithSession` with the request's calls and the session's envelope, signed by `sessionKey`. The reference is
 * the fill transaction, mined when `send` returns. Owner executions are not intents: use `HcaExecutor.owner()`.
 *
 * @internal
 */
export const intentExecutor = (
  l1: HcaChain,
  options: { readonly sessionKey: PrivateKeyAccount }
): HcaExecutor.HcaExecutor<DevnetError.DevnetError> =>
  HcaExecutor.make({
    id: "devnet-intents",
    capabilities: { sessions: true, sponsorship: false, deploys: true },
    send: Effect.fnUntraced(function*(request) {
      const { session } = request
      if (session === undefined) return yield* Effect.die("the devnet intent executor runs session executions only")

      if (!request.deployed) {
        yield* l1.send({
          to: l1.ensV2.hca.standaloneFactory.address,
          data: encodeFunctionData({
            abi: Abis.v2.standaloneHcaFactory,
            functionName: "deploy",
            args: [request.owner, l1.ensV2.hca.standaloneImplementation.address, BigInt(0)]
          })
        })
      }
      const nonce = nextNonce++
      const envelope = yield* sessionEnvelope(l1, session, {
        sessionKey: options.sessionKey,
        calls: request.calls,
        nonce
      })
      const { hash } = yield* l1.send({
        to: l1.ensV2.hca.intentExecutor.address,
        data: encodeFunctionData({
          abi: l1.ensV2.hca.intentExecutor.abi,
          functionName: "executeWithSession",
          args: [
            request.hca,
            Arr.map(request.calls, (call) => ({ target: call.to, value: call.value, callData: call.data })),
            nonce,
            concat([zeroAddress, envelope.data])
          ]
        })
      })

      return hash
    }),
    status: (reference) => Effect.succeed({ status: "success", hashes: Arr.filter([reference], (hash) => isHex(hash)) })
  })
