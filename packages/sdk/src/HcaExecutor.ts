/**
 * HCA executors: how `Hca.route` runs the executions of an HCA, from the owner's wallet, through an ERC-4337 bundler,
 * through Rhinestone, or through an executor of your own.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as Inspectable from "effect/Inspectable"
import type * as Pipeable from "effect/Pipeable"
import type * as Types from "effect/Types"
import type { Account, Address, Hex, TypedDataDefinition } from "viem"

import type * as HcaError from "./HcaError.ts"
import type * as HcaSession from "./HcaSession.ts"
import * as bundlerExecutor from "./internal/hca/executors/bundler.ts"
import * as internal from "./internal/hca/executors/make.ts"
import * as ownerExecutor from "./internal/hca/executors/owner.ts"
import * as pimlicoExecutor from "./internal/hca/executors/pimlico.ts"
import * as rhinestoneExecutor from "./internal/hca/executors/rhinestone.ts"
import type * as Plan from "./Plan.ts"
import type * as Write from "./Write.ts"

const TypeId = "~@ensforge/sdk/HcaExecutor" as const

/**
 * Runs the executions of an HCA for `Hca.route`, failing with `E`. Pass executors in `Hca.route({ executors })`:
 * the route uses the first whose capabilities fit the write.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface HcaExecutor<out E = never> extends Pipeable.Pipeable, Inspectable.Inspectable {
  readonly [TypeId]: { readonly _E: Types.Covariant<E> }
  /** Names the executor in plans, progress references and errors, such as `"bundler"`. */
  readonly id: string
  readonly capabilities: HcaExecutor.Capabilities
}

/**
 * Types of `HcaExecutor`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace HcaExecutor {
  /**
   * What an executor can do beyond running the owner's executions.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Capabilities {
    /** Runs executions a session key signed (`Hca.route({ session })`), without an owner prompt. */
    readonly sessions: boolean
    /** Runs without the owner holding native gas. */
    readonly sponsorship: boolean
    /** Deploys the HCA with its first execution, so the route adds no deployment transaction. */
    readonly deploys: boolean
  }

  /**
   * One execution the route asks an executor to run: calls from the HCA, authorized by its owner or by `session`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Request {
    readonly chainId: number
    readonly hca: Address
    readonly owner: Address
    /** Whether the HCA has code when the execution runs; the first execution of an undeployed HCA deploys it. */
    readonly deployed: boolean
    /** The calls the HCA makes, in order. Funding calls the route added come first. */
    readonly calls: ReadonlyArray<Plan.Call>
    readonly session?: HcaSession.Session | undefined
    /** What the execution does, for a progress display. */
    readonly description: string
    /** Calls that fund the execution, when an executor quotes before the route adds them. */
    readonly setup?: ReadonlyArray<Plan.Call> | undefined
  }

  /**
   * The gas refund an executor quotes for an execution: what the HCA pays the relayer, in a token.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface QuotedRefund {
    readonly token: Address
    /** Token units per unit of gas, scaled by 1e18. */
    readonly exchangeRate: bigint
    /** Gas added to the measured gas when the refund is computed. */
    readonly gasOverhead: bigint
    /** The most the relayer may take. */
    readonly amount: bigint
  }

  /**
   * The failures of executor `X`.
   *
   * @stability stable
   * @category type-level
   * @since 1.3.0
   */
  export type Error<X> = X extends HcaExecutor<infer E> ? E : never
}

/**
 * Checks whether a value is an HCA executor.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isHcaExecutor: (u: unknown) => u is HcaExecutor<unknown> = internal.isHcaExecutor

/**
 * The owner's wallet sends each execution as an `executeByOwner` transaction. The default executor of `Hca.route`.
 *
 * **Details**
 *
 * - The owner pays gas. The HCA's ETH pays the calls' value, and the owner sends what it lacks with them.
 * - An undeployed HCA is deployed by a factory call in the route's setup step.
 * - No sessions and no sponsorship.
 *
 * **Gotchas**
 *
 * - A Safe cannot own the HCA here: the route waits for a transaction, not for a Safe's owners to sign one.
 *
 * **Example** (Explicitly)
 *
 * ```ts import.meta.vitest
 * import { Hca, HcaExecutor } from "@ensforge/sdk"
 *
 * const via = Hca.route({ executors: [HcaExecutor.owner()] })
 *
 * via.id // => "hca"
 * HcaExecutor.owner().capabilities.sessions // => false
 * ```
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const owner: () => HcaExecutor<never> = ownerExecutor.owner

/**
 * Runs executions as owner-signed ERC-4337 UserOperations on EntryPoint v0.7 through any bundler, sponsored by an
 * ERC-7677 paymaster when `paymaster` is set.
 *
 * **Details**
 *
 * - The owner signs each UserOperation (`personal_sign` over its hash) instead of sending a transaction. Without a
 *   paymaster the HCA pays gas from its EntryPoint deposit or balance.
 * - The first operation deploys the HCA through its factory.
 * - No sessions: a write with `session` needs an executor with sessions.
 * - A UserOperation pending longer than `timeout` fails with `HcaError` `HcaExecutionTimeout`. The bundler refusing
 *   it fails with `HcaBundlerRejected`, and the paymaster refusing to sponsor it with `HcaPaymasterRejected`.
 * - The executor loads `viem/account-abstraction`; apps that never call it never bundle it.
 *
 * **Example** (Sponsored by the bundler's paymaster)
 *
 * ```ts import.meta.vitest
 * import { Hca, HcaExecutor } from "@ensforge/sdk"
 *
 * const url = "https://bundler.example/rpc"
 * const executor = HcaExecutor.bundler({ url, paymaster: url })
 * const via = Hca.route({ executors: [executor] })
 *
 * executor.capabilities.sponsorship // => true
 * via.id // => "hca"
 * ```
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const bundler: (options: bundler.Options) => HcaExecutor<never> = bundlerExecutor.bundler

/**
 * Types of `HcaExecutor.bundler`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace bundler {
  /**
   * Where `HcaExecutor.bundler` sends UserOperations.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The bundler's JSON-RPC URL; it must serve EntryPoint v0.7. */
    readonly url: string
    /** The ERC-7677 paymaster that sponsors the UserOperations, often the bundler's own URL. */
    readonly paymaster?: string | undefined
    /** The paymaster's context, such as a sponsorship policy id. */
    readonly paymasterContext?: Readonly<Record<string, unknown>> | undefined
    /** Names the executor; `"bundler"` by default. */
    readonly id?: string | undefined
    /** Milliseconds a UserOperation may stay pending; 180 000 by default. */
    readonly timeout?: number | undefined
  }
}

/**
 * `HcaExecutor.bundler` on Pimlico's hosted bundler and paymaster, on the write's chain.
 *
 * **Details**
 *
 * - Gas prices come from Pimlico (`pimlico_getUserOperationGasPrice`).
 * - `sponsor: true` sends UserOperations through Pimlico's paymaster, under `sponsorshipPolicyId` when set.
 *
 * **Example** (Sponsored)
 *
 * ```ts import.meta.vitest
 * import { Hca, HcaExecutor } from "@ensforge/sdk"
 *
 * const executor = HcaExecutor.pimlico({ apiKey: "pim_…", sponsor: true })
 *
 * executor.id // => "pimlico"
 * executor.capabilities.sponsorship // => true
 * ```
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const pimlico: (options: pimlico.Options) => HcaExecutor<never> = pimlicoExecutor.pimlico

/**
 * Types of `HcaExecutor.pimlico`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace pimlico {
  /**
   * Pimlico's credentials and sponsorship.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly apiKey: string
    /** Sponsor UserOperations with Pimlico's paymaster; `false` by default. */
    readonly sponsor?: boolean | undefined
    readonly sponsorshipPolicyId?: string | undefined
  }
}

/**
 * Runs executions as Rhinestone intents through the app's Rhinestone SDK: owner-signed, or prompt-free with an HCA
 * session (`Hca.route({ session })`). Fees are paid by the HCA in a token, or sponsored.
 *
 * **When to use**
 *
 * Use to run prompt-free registrations and record updates with a session (`HcaSession.authorize`), or sponsored and
 * stablecoin-paid executions.
 *
 * **Details**
 *
 * - SDK requirement: `@rhinestone/sdk@1.22.0` with the ENS app's patch, which adds the standalone HCA account
 *   (`ens-standalone-1.1.0`). Apply the patch in the app with pnpm `patchedDependencies`. ensforge does not depend on
 *   the SDK; pass the instance as `sdk`.
 * - The SDK must derive the HCA's own address. A stock SDK derives another account and fails with `HcaError`
 *   `HcaSdkUnsupported`, before anything is signed.
 * - The owner is `ownerAccount`, else the wallet's account; a browser wallet signs through the wallet.
 * - Session executions need `sessionSigner`, the session key's account. A session's approval and terms travel with
 *   each intent, and the HCA's validator checks them on chain.
 * - The orchestrator's route is checked before signing. An owner-signed intent must run exactly the requested calls
 *   from the HCA, on this chain, with a refund within `maxRefund`. A session's refund must stay within its caps.
 *   Otherwise the send fails with `HcaRouteRejected`, listing the violations.
 * - `sponsored` is `false` by default: the HCA pays each execution's fee in `feeToken` (default: the session's refund
 *   token, else the deployment's USDC). A session pays only in its refund token (`HcaActionNotAllowed`).
 * - `quote` prices each execution from its route; `quoteRefund` sizes a session's refund caps
 *   (`HcaSession.authorize({ executor })`).
 * - Status follows the intent until its fill transaction is known.
 *
 * **Example** (Session executions)
 *
 * ```ts import.meta.vitest
 * import { Hca, HcaExecutor, type HcaSession } from "@ensforge/sdk"
 * import type { Account } from "viem"
 *
 * // `sdk` is the app's `@rhinestone/sdk@1.22.0` instance, with the ENS patch.
 * const viaSession = (sdk: HcaExecutor.RhinestoneSdk, sessionSigner: Account, session: HcaSession.Session) =>
 *   Hca.route({ executors: [HcaExecutor.rhinestone({ sdk, sessionSigner })], session })
 *
 * typeof viaSession // => "function"
 * ```
 *
 * **Example** (Owner-signed, sponsored)
 *
 * ```ts import.meta.vitest
 * import { Hca, HcaExecutor } from "@ensforge/sdk"
 *
 * const viaSponsored = (sdk: HcaExecutor.RhinestoneSdk) =>
 *   Hca.route({ executors: [HcaExecutor.rhinestone({ sdk, sponsored: true })] })
 *
 * typeof viaSponsored // => "function"
 * ```
 *
 * @stability stable
 * @category executors
 * @since 1.3.0
 */
export const rhinestone: (options: rhinestone.Options) => HcaExecutor<never> = rhinestoneExecutor.rhinestone

/**
 * Types of `HcaExecutor.rhinestone`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace rhinestone {
  /**
   * The SDK, signers and fee terms of `HcaExecutor.rhinestone`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** A Rhinestone SDK instance with standalone HCA support, created by the app. */
    readonly sdk: RhinestoneSdk
    /** The session key's signer, for session executions. */
    readonly sessionSigner?: Account | undefined
    /** The HCA owner's signer for owner-signed intents; the wallet's account by default. */
    readonly ownerAccount?: Account | undefined
    /** Ask the orchestrator to sponsor fees; `false` by default. Needs a Rhinestone project that sponsors gas. */
    readonly sponsored?: boolean | undefined
    /** The token the HCA pays fees in; the session's refund token, else the deployment's USDC, by default. */
    readonly feeToken?: Address | undefined
    /**
     * Ceilings on an owner-signed intent's refund; a route above them is not signed. Sessions use their own caps.
     * By default the widest a session can have: 20e9 per gas, 100M gas of overhead and 100 USDC.
     */
    readonly maxRefund?: {
      readonly exchangeRate?: bigint | undefined
      readonly gasOverhead?: bigint | undefined
      readonly amount?: bigint | undefined
    } | undefined
  }
}

/**
 * The parts of a Rhinestone SDK instance `HcaExecutor.rhinestone` uses, structurally, so ensforge never depends on
 * the SDK.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RhinestoneSdk {
  readonly createAccount: (config: unknown) => PromiseLike<RhinestoneAccount>
  readonly getIntentStatus: (id: bigint) => PromiseLike<{
    readonly status: string
    readonly fill?: { readonly hash?: Hex | undefined } | undefined
  }>
}

/**
 * A Rhinestone SDK account, as `RhinestoneSdk.createAccount` returns it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RhinestoneAccount {
  readonly getAddress: () => Address
  readonly prepareTransaction: (transaction: unknown) => PromiseLike<unknown>
  readonly signTransaction: (prepared: unknown) => PromiseLike<unknown>
  readonly submitTransaction: (signed: unknown) => PromiseLike<{ readonly id: bigint | string }>
  /** The typed data the owner signs for a prepared transaction; checked against the route when present. */
  readonly getTransactionMessages?:
    | ((prepared: unknown) => {
      readonly origin: ReadonlyArray<TypedDataDefinition>
      readonly destination: TypedDataDefinition
    })
    | undefined
}

/**
 * Makes an executor from Promise functions: another bundler SDK, a relayer, or a service of your own.
 *
 * **Details**
 *
 * - `send` runs one execution and returns a reference; `status` reports where that reference is. Return
 *   `{ status: "failed" }` without hashes for an execution that never landed: the write can send it again.
 * - `quote` returns the fees an execution costs, shown on the plan; `quoteRefund` sizes a session's refund caps
 *   (`HcaSession.authorize({ executor })`).
 * - Without `send`, the owner's wallet sends the executions, as `HcaExecutor.owner()` does.
 * - A rejection that is an ensforge error passes through. Anything else becomes `HcaError` `HcaExecutionFailed`,
 *   with the rejection as its `cause`.
 *
 * **Example** (A relayer)
 *
 * ```ts import.meta.vitest
 * import { HcaExecutor } from "@ensforge/sdk"
 *
 * const relayer = HcaExecutor.make({
 *   id: "relayer",
 *   capabilities: { sessions: false, sponsorship: true, deploys: false },
 *   send: async (request) => `${request.hca}:${request.calls.length}`,
 *   status: async () => ({ status: "pending" })
 * })
 *
 * relayer.id // => "relayer"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const make: (options: make.Options) => HcaExecutor<HcaError.HcaError> = internal.fromPromise

/**
 * Types of `HcaExecutor.make`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace make {
  /**
   * The members of an executor made with `HcaExecutor.make`, each returning a Promise.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly id: string
    readonly capabilities: HcaExecutor.Capabilities
    readonly send?: ((request: HcaExecutor.Request, context: Write.Write.Via.Context) => Promise<string>) | undefined
    readonly status?:
      | ((reference: string, context: Write.Write.Via.Context) => Promise<Write.Write.Via.Status>)
      | undefined
    readonly quote?:
      | ((request: HcaExecutor.Request, context: Write.Write.Via.Context) => Promise<ReadonlyArray<Plan.Fee>>)
      | undefined
    readonly quoteRefund?:
      | ((
        request: HcaExecutor.Request,
        context: Write.Write.Via.Context
      ) => Promise<HcaExecutor.QuotedRefund | undefined>)
      | undefined
  }
}
