/**
 * `.eth` registration and renewal: availability, prices and the registrar's parameters, and the writes that commit,
 * register and renew names.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import type * as InputError from "./InputError.ts"
import { commitmentOf } from "./internal/registration/commitment.ts"
import * as duration from "./internal/registration/duration.ts"
import { getPrice as getPriceEffect } from "./internal/registration/price.ts"
import * as reads from "./internal/registration/reads.ts"
import { getRenewalPrice as getRenewalPriceEffect } from "./internal/registration/renewal.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as Records from "./Records.ts"
import type * as RegistrationError from "./RegistrationError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as Write from "./Write.ts"

/**
 * An ERC-20 to pay with: `"usdc"` or `"dai"` as the deployment lists them, or the address of any token the
 * registrar's price oracle accepts. The ENSv2 registrar takes no ETH.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type PaymentToken = "usdc" | "dai" | Address

/**
 * An ERC-20's metadata. Amounts are in its smallest unit.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface TokenInfo {
  readonly address: Address
  readonly symbol: string
  readonly decimals: number
}

/**
 * The contract that renews a name: ENSv2's `ETHRegistrar`, or `ETHRenewerV1` for a name still on ENSv1.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RenewalRoute = "v2-registrar" | "v1-renewer"

/**
 * The price of registering a name: its base rent and the premium of a recently released name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Price {
  readonly base: bigint
  readonly premium: bigint
  readonly total: bigint
  readonly token: TokenInfo
}

/**
 * The price of renewing names, name by name.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RenewalPrice {
  readonly total: bigint
  readonly token: TokenInfo
  readonly items: ReadonlyArray<{
    readonly name: string
    readonly route: RenewalRoute
    readonly amount: bigint
    /** The name's expiry before the renewal. */
    readonly expiry: bigint
    /** Seconds the renewal adds; `0n` for a name that already reaches `until`. */
    readonly duration: bigint
  }>
}

/**
 * The registrar's parameters, in seconds, and the payment tokens its oracle accepts.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Parameters {
  readonly registrar: Address
  readonly renewer: Address
  readonly priceOracle: Address
  readonly minCommitmentAge: bigint
  readonly maxCommitmentAge: bigint
  readonly minDuration: bigint
  readonly gracePeriod: bigint
  /** The deployment's listed tokens the oracle accepts now. */
  readonly paymentTokens: ReadonlyArray<TokenInfo>
}

/**
 * Where a commitment is: `pending` until its minimum age, `ready` to register, `expired` after its maximum age, or
 * `unknown`, never made or already used. Times are block timestamps.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface CommitmentStatus {
  readonly status: "pending" | "ready" | "expired" | "unknown"
  readonly committedAt: bigint | null
  readonly readyAt: bigint | null
  readonly expiresAt: bigint | null
}

/**
 * Options of `Registration.register` and `Registration.commit`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface RegisterOptions {
  /** `.eth` second-level names, such as `"alice.eth"`. They are normalized first. */
  readonly names: string | ReadonlyArray<string>
  /** Seconds, such as `Registration.years(1)`. */
  readonly duration: bigint
  /** The names' owner. The signer by default. */
  readonly owner?: Address | undefined
  /**
   * `"owned"`: the sender's shared PermissionedResolver, the one the ENS app uses for the wallet. `"new"`: a new
   * PermissionedResolver per name. An address: that resolver. `null`: none. The shared one by default when the
   * signer owns the names, a new one otherwise.
   */
  readonly resolver?: "owned" | "new" | Address | null | undefined
  /** Records each name gets. A resolver ensforge deploys gets the owner's ETH address unless `addresses` sets one. */
  readonly records?: Omit<Records.Changes, "pubkey"> | undefined
  /** Makes the one name the signer's primary name. */
  readonly primaryName?: boolean | undefined
  /** USDC by default. */
  readonly paymentToken?: PaymentToken | undefined
  /** A registry for the names' subnames. */
  readonly subregistry?: Address | undefined
  /** 1 to 32 bytes of hex, left padded: an address is the ENS app's tag for it. */
  readonly referrer?: Hex | undefined
  /** The commitment secret: random by default, and returned in the write's value. Pass it to reveal later. */
  readonly secret?: Hex | undefined
}

/**
 * Types of `Registration.isAvailable`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace isAvailable {
  /**
   * What `Registration.isAvailable` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }
}

/**
 * Aborts a Promise read: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * Whether a `.eth` name can be registered now.
 *
 * **Details**
 *
 * - A name in its grace period, or still reserved for an ENSv1 name, is not available.
 * - Nor is a label the registrar's price oracle does not sell, such as one of one or two characters.
 *
 * **Example** (Checking a name)
 *
 * ```ts
 * import { Ensforge, Registration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const available = await Registration.isAvailable(ens, { name: "alice.eth" })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const isAvailable = (ens: Ensforge.Ensforge, options: isAvailable.Parameters & SignalOption): Promise<boolean> =>
  run(reads.isAvailable(ens, options), options)

/**
 * Types of `Registration.getPrice`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getPrice {
  /**
   * What `Registration.getPrice` prices.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly name: string
    /** Seconds. */
    readonly duration: bigint
    /** USDC by default. */
    readonly paymentToken?: PaymentToken | undefined
    /** A future block timestamp to price the premium at, as it decays. */
    readonly at?: bigint | undefined
  }
}

/**
 * The price of registering a `.eth` name for `duration`, in the payment token.
 *
 * **Details**
 *
 * - Now, it is the registrar's own `getRegisterPrice`, the price `register` charges in the next block.
 * - At a past block, it asks the oracle the registrar used then: the oracle's owner can replace it.
 * - With `at`, it prices the premium of a released name as it will be at that time.
 * - A name not released at that time (registered, reserved for an ENSv1 name, or in grace) is priced at its rent
 *   alone, with no premium. `register` refuses it until it is released, at the highest premium.
 * - Fails with `RegistrationError` (`DurationTooShort`) below the registrar's minimum, and with
 *   `PaymentTokenUnsupported` for a token the oracle refuses.
 *
 * **Example** (A year in DAI)
 *
 * ```ts
 * import { Ensforge, Registration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const price = await Registration.getPrice(ens, {
 *   name: "alice.eth",
 *   duration: Registration.years(1),
 *   paymentToken: "dai"
 * })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getPrice = (ens: Ensforge.Ensforge, options: getPrice.Parameters & SignalOption): Promise<Price> =>
  run(getPriceEffect(ens, options), options)

/**
 * How long a renewal lasts: one duration for every name, or each name up to one expiry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type RenewalLength =
  | {
    /** Seconds added to each name's expiry. */
    readonly duration: bigint
    readonly until?: undefined
  }
  | {
    /** The block timestamp every name should expire at, at least. Names already there are not renewed. */
    readonly until: bigint
    readonly duration?: undefined
  }

/**
 * Types of `Registration.getRenewalPrice`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getRenewalPrice {
  /**
   * What `Registration.getRenewalPrice` prices.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & RenewalLength & {
    readonly names: string | ReadonlyArray<string>
    /** USDC by default. */
    readonly paymentToken?: PaymentToken | undefined
  }
}

/**
 * The price of renewing names, with each name's route and expiry.
 *
 * **Details**
 *
 * - A name on ENSv2 renews through the ETHRegistrar, a name still on ENSv1 through ETHRenewerV1.
 * - It does not apply `renew`'s checks: a duration that would leave a name in grace expired is priced all the same.
 * - Fails with `NameError` (`NameNotRenewable`) for a name neither registered nor in grace.
 *
 * **Example** (Renewing two names to one date)
 *
 * ```ts
 * import { Ensforge, Registration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const price = await Registration.getRenewalPrice(ens, { names: ["alice.eth", "bob.eth"], until: 1_830_000_000n })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getRenewalPrice = (
  ens: Ensforge.Ensforge,
  options: getRenewalPrice.Parameters & SignalOption
): Promise<RenewalPrice> => run(getRenewalPriceEffect(ens, options), options)

/**
 * Types of `Registration.getParameters`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getParameters {
  /**
   * What `Registration.getParameters` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions
}

/**
 * The registrar's contracts, commitment ages, minimum duration, grace period and accepted payment tokens.
 *
 * **Example** (Showing the minimum duration)
 *
 * ```ts
 * import { Ensforge, Registration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const { minDuration, paymentTokens } = await Registration.getParameters(ens)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getParameters = (
  ens: Ensforge.Ensforge,
  options?: getParameters.Parameters & SignalOption
): Promise<Parameters> => run(reads.getParameters(ens, options ?? {}), options)

/**
 * Types of `Registration.getCommitmentStatus`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getCommitmentStatus {
  /**
   * What `Registration.getCommitmentStatus` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly commitment: Hex }
}

/**
 * Where a commitment is, with the times it becomes ready and expires.
 *
 * **Example** (Waiting for a commitment)
 *
 * ```ts
 * import { Ensforge, Registration } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const { status, readyAt } = await Registration.getCommitmentStatus(ens, { commitment })
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getCommitmentStatus = (
  ens: Ensforge.Ensforge,
  options: getCommitmentStatus.Parameters & SignalOption
): Promise<CommitmentStatus> => run(reads.getCommitmentStatus(ens, options), options)

/**
 * Types of `Registration.commit`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace commit {
  /**
   * What `Registration.commit` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Output {
    /** The secret the commitments hide; `Registration.register` needs it with the same options. */
    readonly secret: Hex
    readonly commitments: ReadonlyArray<Hex>
    /** The first block timestamp at which the names can be registered. */
    readonly readyAt: bigint
  }

  /**
   * What planning `Registration.commit` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | RegistrationError.RegistrationError
    | ResolverError.ResolverError
}

/**
 * Commits to registering names, without registering them: reveal later with `Registration.register`, the same
 * options and the returned `secret`.
 *
 * **Details**
 *
 * - Making the write reads nothing and never fails. Every check runs when it is prepared, simulated or sent.
 * - It checks what `register` would: availability, the duration, the resolver and the payment token.
 * - The commitment includes the resolver: the default shared resolver changes it, so reveal with the same `resolver`
 *   and the same signer.
 * - Fails with `RegistrationError` (`CommitmentExists`, with `readyAt`) when every name already has an unexpired
 *   commitment. An expired one is made again, with `COMMITMENT_RECOMMITTED`.
 *
 * **Example** (Commit now, register later)
 *
 * ```ts
 * import { Ensforge, Registration, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, wallet: walletClient })
 * const options = { names: "alice.eth", duration: Registration.years(1) }
 * const { value } = await Write.send(ens, Registration.commit(options))
 * // Once the chain reaches `value.readyAt`, possibly in another session:
 * await Write.send(ens, Registration.register({ ...options, secret: value.secret }))
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const commit = (options: RegisterOptions): Write.Write<commit.Output, commit.ErrorType> =>
  // Reads fail with `ChainError` and `ConfigError` too, which every send names (`Write.SendError`).
  writes.make<commit.Output, EnsforgeError.EnsforgeError>({
    options,
    operation: "Registration.commit",
    contractKind: "registrar",
    // The planner loads with the first write, so reads never pay for it.
    plan: (context) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/commitPlan.ts")),
        (planner) => planner.plan(options, context)
      ),
    value: () => ({ secret: "0x", commitments: [], readyAt: BigInt(0) }),
    confirmed: (input) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/commitPlan.ts")),
        (planner) => planner.confirmed(input)
      )
  }) as Write.Write<commit.Output, commit.ErrorType>

/**
 * Types of `Registration.register`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace register {
  /**
   * What `Registration.register` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Output {
    readonly secret: Hex
    readonly commitments: ReadonlyArray<Hex>
    /** The registered names, with the token ids and expiries the registry holds after the receipt. */
    readonly names: ReadonlyArray<{ readonly name: string; readonly tokenId: bigint; readonly expiry: bigint }>
    /** What the registrar charged, in the payment token. */
    readonly paid: bigint
  }

  /**
   * What planning `Registration.register` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType =
    | InputError.InputError
    | NameError.NameError
    | RegistrationError.RegistrationError
    | ResolverError.ResolverError
    | AuthorizationError.AuthorizationError
}

/**
 * Registers `.eth` names: commits, waits for the commitment's minimum age, then registers them, with records and a
 * primary name.
 *
 * **Details**
 *
 * - Making the write reads nothing and never fails. Every check runs when it is prepared, simulated or sent, so a
 *   registration that cannot succeed fails before the wallet pays.
 * - The plan waits `MIN_COMMITMENT_AGE + 1` seconds of chain time between the commit and the reveal: a registration
 *   takes a minute or more.
 * - A commitment made before with the same options and `secret` is reused: one that is not ready yet is waited for,
 *   an expired one is made again.
 * - The approval goes with the commit, so a batching wallet asks once before the wait. A new approval is the price
 *   plus 2%, as the premium and the oracle can move it; an allowance that covers the price is reused.
 * - When the signer owns the names, they get its shared resolver, which is deployed once and reused, with their
 *   records in the reveal. Otherwise each name gets a new resolver, with its records written while it deploys.
 * - Through `via`, everything after the wait is one execution: the approval, the registrations, records, the primary
 *   name, and the approval reset to 0.
 * - The value's `names` and `paid` come from the receipts, so the send waits for them even with `confirmations: 0`.
 *
 * **Gotchas**
 *
 * - The commitment includes the resolver. The default shared resolver makes it differ from a commitment made with
 *   `resolver: "new"`, or by ensforge 1.1.
 * - Keep the returned `secret`, or the prepared `Plan`, to reveal after an interruption: preparing the write again
 *   draws a new secret.
 *
 * **Example** (Registering a name)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 *
 * const write = Registration.register({
 *   names: "alice.eth",
 *   duration: Registration.years(1),
 *   records: { texts: { url: "https://alice.dev" } },
 *   primaryName: true
 * })
 *
 * write.operation // => "Registration.register"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const register = (options: RegisterOptions): Write.Write<register.Output, register.ErrorType> =>
  writes.make<register.Output, EnsforgeError.EnsforgeError>({
    options,
    operation: "Registration.register",
    contractKind: "registrar",
    plan: (context) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/registerPlan.ts")),
        (planner) => planner.plan(options, context)
      ),
    value: () => ({ secret: "0x", commitments: [], names: [], paid: BigInt(0) }),
    confirmed: (input) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/registerPlan.ts")),
        (planner) => planner.confirmed(input)
      )
  }) as Write.Write<register.Output, register.ErrorType>

/**
 * Types of `Registration.renew`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace renew {
  /**
   * What `Registration.renew` renews.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = RenewalLength & {
    readonly names: string | ReadonlyArray<string>
    /** USDC by default. */
    readonly paymentToken?: PaymentToken | undefined
    /** 1 to 32 bytes of hex, left padded. */
    readonly referrer?: Hex | undefined
  }

  /**
   * What `Registration.renew` returns once sent.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Output {
    /** The renewed names with their new expiries. */
    readonly names: ReadonlyArray<{ readonly name: string; readonly expiry: bigint }>
    readonly paid: bigint
  }

  /**
   * What planning `Registration.renew` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = InputError.InputError | NameError.NameError | RegistrationError.RegistrationError
}

/**
 * Renews `.eth` names, for anyone who pays, on ENSv2 or through ETHRenewerV1 for names still on ENSv1.
 *
 * **Details**
 *
 * - `until` renews each name up to one expiry. A name already there is left out with `NAME_ALREADY_RENEWED`, so a
 *   retry never pays twice. When every name is, it fails with `NameError` (`NameAlreadyRenewed`).
 * - A name in grace renews from its old expiry. A renewal that would leave it expired, or expiring within a day,
 *   fails with `RegistrationError` (`DurationTooShort`).
 * - Approvals are exact, one per renewing contract: a renewal has no premium to move its price.
 * - Each call of at most 25 names is its own step, so a resumed plan does not renew a mined call's names again.
 *
 * **Example** (Renewing to a date)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 *
 * const write = Registration.renew({ names: ["alice.eth", "bob.eth"], until: 1_830_000_000n })
 *
 * write.operation // => "Registration.renew"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const renew = (options: renew.Options): Write.Write<renew.Output, renew.ErrorType> =>
  writes.make<renew.Output, EnsforgeError.EnsforgeError>({
    options,
    operation: "Registration.renew",
    contractKind: "registrar",
    plan: (context) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/renewPlan.ts")),
        (planner) => planner.plan(options, context)
      ),
    value: () => ({ names: [], paid: BigInt(0) }),
    confirmed: (input) =>
      Effect.flatMap(
        Effect.promise(() => import("./internal/registration/renewPlan.ts")),
        (planner) => planner.confirmed(input)
      )
  }) as Write.Write<renew.Output, renew.ErrorType>

/**
 * `n` days, in seconds. A fraction of a day rounds to the nearest second.
 *
 * **Example** (28 days)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 *
 * Registration.days(28) // => 2419200n
 * Registration.days(1.5) // => 129600n
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const days: (n: number | bigint) => bigint = duration.days

/**
 * `n` years of 365 days, in seconds. A fraction of a year rounds to the nearest second.
 *
 * **Details**
 *
 * The registrar charges by the second and adds the duration to the expiry, so a year of 365 days ends a day before
 * the anniversary when it spans February 29. Renew with `until` to reach a date exactly.
 *
 * **Example** (A year)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 *
 * Registration.years(1) // => 31536000n
 * Registration.years(1.5) // => 47304000n
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const years: (n: number | bigint) => bigint = duration.years

/**
 * Types of `Registration.makeCommitment`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace makeCommitment {
  /**
   * What a commitment commits to.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Input {
    readonly name: string
    readonly owner: Address
    readonly secret: Hex
    /** `null` for no resolver. */
    readonly resolver: Address | null
    readonly duration: bigint
    readonly subregistry?: Address | undefined
    readonly referrer?: Hex | undefined
  }
}

/**
 * The commitment ETHRegistrar stores for a registration, for integrators who commit from elsewhere.
 *
 * **Details**
 *
 * It checks its input as a registration does: a `.eth` second-level name, addresses, a 32-byte secret, a duration
 * of at most 100 years, and a referrer of 1 to 32 bytes. A failure is an `InputError`.
 *
 * **Example** (A commitment)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 * import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
 *
 * const commitment = Registration.makeCommitment({
 *   name: "alice.eth",
 *   owner: "0x0000000000000000000000000000000000000001",
 *   secret: "0x0000000000000000000000000000000000000000000000000000000000000002",
 *   resolver: null,
 *   duration: Registration.years(1)
 * })
 *
 * Result.isSuccess(commitment) // => true
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const makeCommitment = (input: makeCommitment.Input): Result.Result<Hex, InputError.InputError> =>
  commitmentOf(input, { operation: "Registration.makeCommitment" })

/**
 * `Registration.makeCommitment`, throwing its `InputError`.
 *
 * **Example** (A fixed commitment)
 *
 * ```ts import.meta.vitest
 * import { Registration } from "@ensforge/sdk"
 *
 * Registration.makeCommitmentUnsafe({
 *   name: "alice.eth",
 *   owner: "0x0000000000000000000000000000000000000001",
 *   secret: "0x0000000000000000000000000000000000000000000000000000000000000002",
 *   resolver: null,
 *   duration: Registration.years(1)
 * }) // => "0x3b3f207513d8ded6b71b6f7e8fb9c01f8c04e995e2dabe32de8aab3279c791f6"
 * ```
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const makeCommitmentUnsafe = (input: makeCommitment.Input): Hex => Result.getOrThrow(makeCommitment(input))
