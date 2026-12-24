/**
 * HCA sessions: the owner approves a session key once, and the key then acts for the HCA without further prompts.
 * The key stays within a fixed policy: register names, write one resolver's records, and set the owner's primary name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { type Address, type Hex, isAddress, isHex } from "viem"

import type * as ChainError from "./ChainError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as HcaError from "./HcaError.ts"
import type * as HcaExecutor from "./HcaExecutor.ts"
import * as InputError from "./InputError.ts"
import { authorize as authorizeSession } from "./internal/hca/session/authorize.ts"
import { checkSessionCalls } from "./internal/hca/session/checkCalls.ts"
import * as status from "./internal/hca/session/status.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as Plan from "./Plan.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * Aborts a Promise call: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * The EIP-712 domain a session approval is signed under, by its deployment capability name.
 *
 * **Details**
 *
 * - `smart-session`: Rhinestone's `SmartSessionEmissary` domain, used by the contracts-v2 v1.0.1 validator (mainnet).
 * - `hca`: the `ENS HCA Authorization` domain of the contracts-v2 v2.0.2 validator (Sepolia).
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type SigningDomain = "smart-session" | "hca"

// Sessions are read back from storage, so their addresses and hex fields are checked.
const AddressSchema = Schema.String.pipe(
  Schema.refine((s): s is Address => isAddress(s, { strict: false }), { expected: "an address" })
)
const HexSchema = Schema.String.pipe(Schema.refine((s): s is Hex => isHex(s), { expected: "hex data" }))

/**
 * The limits a session approval binds besides its key and its account: its expiry, the HCA's session nonce, the one
 * resolver it may deploy and write, and the gas refund an executor may take.
 *
 * **Details**
 *
 * - `validUntil` is in Unix seconds, compared with the block timestamp.
 * - `sessionNonce` is the HCA's when the session was approved. `HcaSession.revokeAll` increments it, which revokes the
 *   session.
 * - The refund caps bound what an intent executor charges the HCA: base units of `refundToken` per ETH, gas added to
 *   the measured gas, and the most per execution.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export class Terms extends Schema.Class<Terms>("@ensforge/sdk/HcaSession/Terms")({
  validUntil: Schema.Number,
  sessionNonce: Schema.BigInt,
  resolver: AddressSchema,
  refundToken: AddressSchema,
  maxRefundExchangeRate: Schema.BigInt,
  maxRefundGasOverhead: Schema.BigInt,
  maxRefundAmount: Schema.BigInt
}) {}

/**
 * A session the HCA owner approved: a key that may send executions of the HCA within the session policy.
 *
 * **Details**
 *
 * - A Schema class. Store it and send it to the session key holder with `HcaSession.toJson`. It holds no secret: the
 *   session key itself stays with the app.
 * - `signingDomain` names the domain `ownerSignature` was signed under. A session signed under another deployment's
 *   domain is refused there (`HcaSession.getStatus` says `"signing-domain"`).
 * - `chains` lists every chain and session digest the owner signed, this chain first.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export class Session extends Schema.Class<Session>("@ensforge/sdk/HcaSession")({
  chainId: Schema.Number,
  hca: AddressSchema,
  owner: AddressSchema,
  sessionKey: AddressSchema,
  terms: Terms,
  permissionId: HexSchema,
  sessionDigest: HexSchema,
  chains: Schema.Array(Schema.Struct({ chainId: Schema.Number, sessionDigest: HexSchema })),
  ownerSignature: HexSchema,
  signingDomain: Schema.Literals(["smart-session", "hca"])
}) {}

// Sessions are stored and sent to a session key holder as JSON: bigints as decimal strings.
const SessionJson = Schema.fromJsonString(Schema.toCodecJson(Session))

/**
 * Writes a session as JSON, bigints as decimal strings, for `HcaSession.fromJson` to read back.
 *
 * **Example** (Storing a session and reading it back)
 *
 * ```ts import.meta.vitest
 * import { HcaSession } from "@ensforge/sdk"
 *
 * const session = new HcaSession.Session({
 *   chainId: 1,
 *   hca: "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8",
 *   owner: "0xd4BAA6F3a5DfD5Cb45C7c7238b0aaE2538812539",
 *   sessionKey: "0x0000000000000000000000000000000000000001",
 *   terms: new HcaSession.Terms({
 *     validUntil: 1_800_000_000,
 *     sessionNonce: 0n,
 *     resolver: "0x04B48A429040bD220157E7A4b1CB46579A1F4750",
 *     refundToken: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
 *     maxRefundExchangeRate: 20_000_000_000n,
 *     maxRefundGasOverhead: 500_000n,
 *     maxRefundAmount: 100_000_000n
 *   }),
 *   permissionId: "0x01",
 *   sessionDigest: "0x02",
 *   chains: [{ chainId: 1, sessionDigest: "0x02" }],
 *   ownerSignature: "0x03",
 *   signingDomain: "smart-session"
 * })
 *
 * const text = HcaSession.toJson(session)
 * const read = HcaSession.fromJsonUnsafe(text)
 *
 * read.terms.maxRefundAmount // => 100_000_000n
 * read instanceof HcaSession.Session // => true
 * ```
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const toJson = (session: Session): string => Schema.encodeSync(SessionJson)(session)

/**
 * Reads a session `HcaSession.toJson` wrote, checking its shape.
 *
 * **Gotchas**
 *
 * - Fails with `InputError` (`InvalidArgument`) when the text is not a session.
 *
 * **Example** (Rejecting text that is not a session)
 *
 * ```ts import.meta.vitest
 * import { HcaSession } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.isFailure(HcaSession.fromJson("{}")) // => true
 * ```
 *
 * @see fromJsonUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJson = (text: string): Result.Result<Session, InputError.InputError> =>
  Result.mapError(
    Schema.decodeUnknownResult(SessionJson)(text),
    (cause) =>
      new InputError.InputError({
        reason: new InputError.InvalidArgument({
          argument: "session",
          detail: "pass text HcaSession.toJson wrote",
          cause
        }),
        operation: "HcaSession.fromJson"
      })
  )

/**
 * Reads a session `HcaSession.toJson` wrote, throwing when the text is not one.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidArgument`) when the text is not a session.
 *
 * @see fromJson
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJsonUnsafe = (text: string): Session => Result.getOrThrow(fromJson(text))

/**
 * Types of `HcaSession.authorize`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace authorize {
  /**
   * The session to approve.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The session key's address. The key itself stays with the app. */
    readonly sessionKey: Address
    /** Unix seconds after which the session is invalid. */
    readonly validUntil: number
    /** The one resolver the session may deploy and write records to. The HCA's shared resolver by default. */
    readonly resolver?: Address | undefined
    /**
     * The gas refund an executor may take. The token defaults to the executor's quoted one, then the deployment's
     * USDC. The caps default to the ENS app's: $20k per ETH, 100 USDC per execution, and four times the executor's
     * quoted gas overhead, between 500k and 100M gas.
     */
    readonly refund?: {
      readonly token?: Address | undefined
      readonly maxExchangeRate?: bigint | undefined
      readonly maxGasOverhead?: bigint | undefined
      readonly maxAmount?: bigint | undefined
    } | undefined
    /** The executor whose `quoteRefund` sizes the gas overhead cap (M34). */
    readonly executor?: HcaExecutor.HcaExecutor<any> | undefined
    /** The owner who signs: the client's account by default. */
    readonly account?: Address | undefined
  }

  /**
   * What `HcaSession.authorize` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | HcaError.HcaError
    | InputError.InputError
    | WalletError.WalletError
    | ChainError.ChainError
    | ConfigError.ConfigError
}

/**
 * The owner approves a session key for their HCA, and gets the session to store. Sends nothing.
 *
 * **Details**
 *
 * - The wallet signs one EIP-712 approval, under the session domain of the client's deployment.
 * - The HCA may be undeployed: the session holds its predicted address and nonce `0`, and the first execution
 *   deploys it.
 * - Fails with `InputError` (`InvalidArgument`) when `validUntil` is not a whole number, when it or a refund cap does
 *   not fit the validator's 48 or 96 bits, and when the deployment has no default refund token and none is given.
 * - With `executor`, a failed `quoteRefund` fails the approval.
 *
 * **Example** (Approving a session key for an hour)
 *
 * ```ts
 * import { Ensforge, HcaSession } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const session = await HcaSession.authorize(ens, {
 *   sessionKey: "0x0000000000000000000000000000000000000001",
 *   validUntil: Math.floor(Date.now() / 1000) + 3600
 * })
 * localStorage.setItem("session", HcaSession.toJson(session))
 * ```
 *
 * @stability stable
 * @category signing
 * @since 1.3.0
 */
export const authorize = (ens: Ensforge.Ensforge, options: authorize.Options & SignalOption): Promise<Session> =>
  run(Effect.map(authorizeSession(ens, options), (fields) => new Session(fields)), options)

/**
 * Types of `HcaSession.getStatus`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getStatus {
  /**
   * The session to check.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly session: Session
  }

  /**
   * Why a session cannot be used.
   *
   * **Details**
   *
   * - `chain`: it was approved for another chain.
   * - `expired`: `validUntil` has passed in chain time.
   * - `revoked`: the HCA's session nonce moved on (`HcaSession.revokeAll`).
   * - `signing-domain`: it was signed under the other session domain than this deployment's validator checks.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Problem = "chain" | "expired" | "revoked" | "signing-domain"

  /**
   * Whether the session can be used, and why not.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Value {
    readonly valid: boolean
    readonly problem: Problem | null
  }

  /**
   * What `HcaSession.getStatus` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = HcaError.HcaError | ChainError.ChainError | ConfigError.ConfigError
}

/**
 * Reads whether a stored session can still authorize executions of its HCA on the client's chain.
 *
 * **Example** (Checking a stored session before using it)
 *
 * ```ts
 * import { Ensforge, HcaSession } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const session = HcaSession.fromJson(localStorage.getItem("session") ?? "")
 * const { valid, problem } = await HcaSession.getStatus(ens, { session })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getStatus = (
  ens: Ensforge.Ensforge,
  options: getStatus.Parameters & SignalOption
): Promise<getStatus.Value> => run(status.getStatus(ens, options.session), options)

/**
 * Types of `HcaSession.checkCalls`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace checkCalls {
  /**
   * The session and the calls its HCA would make.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly session: Session
    readonly calls: ReadonlyArray<Plan.Call>
  }
}

/**
 * Checks calls against the session policy the HCA validator enforces, before anything is signed.
 *
 * **Details**
 *
 * The policy allows, with no value: `commit` and `register` on the `.eth` registrar (to the owner, with the session's
 * resolver and no subregistry), record setters on the session's resolver and its deployment, the owner's primary
 * name, payment approvals to the registrar, and one pull of the refund token from the owner: a `permit` followed by
 * a `transferFrom` of the same amount, next to an action. Anything else fails with `HcaError`
 * (`HcaActionNotAllowed`), naming the call.
 *
 * **Example** (Checking a record write)
 *
 * ```ts
 * import { Ensforge, HcaSession } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * await HcaSession.checkCalls(ens, { session, calls: plan.calls })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const checkCalls = (ens: Ensforge.Ensforge, options: checkCalls.Parameters & SignalOption): Promise<void> =>
  run(
    Effect.withSpan(Effect.fromResult(checkSessionCalls(ens, options.session, options.calls)), "HcaSession.checkCalls"),
    options
  )

/**
 * Types of `HcaSession.revokeAll`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace revokeAll {
  /**
   * What planning `HcaSession.revokeAll` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = HcaError.HcaError | WalletError.WalletError
}

/**
 * Revokes every session of the signer's HCA by incrementing its session nonce.
 *
 * **Details**
 *
 * - The owner sends `revokeSessions()` itself, also when the write is sent through `Hca.route()`.
 * - An undeployed HCA is deployed first, so sessions approved for its predicted address are revoked too.
 *
 * **Example** (Revoking every session)
 *
 * ```ts import.meta.vitest
 * import { HcaSession } from "@ensforge/sdk"
 *
 * const write = HcaSession.revokeAll()
 *
 * write.operation // => "HcaSession.revokeAll"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const revokeAll = (): Write.Write<void, revokeAll.ErrorType> =>
  writes.lazy(
    "HcaSession.revokeAll",
    undefined,
    () => import("./internal/hca/session/revoke.ts").then((planner) => planner.revokeAll())
  ) as Write.Write<void, revokeAll.ErrorType>
