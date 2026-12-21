/**
 * The ENSv1 NameWrapper: its fuses by name, fuse masks built from and read as fuse names, a wrapped name's data, and
 * the writes that wrap, unwrap, burn fuses and sync expiries.
 *
 * **Details**
 *
 * A fuse is a bit that, once burned, restricts what can be done with a wrapped name until the wrapper's expiry. The
 * low 16 bits are fuses the owner burns, the high 16 bits fuses the parent burns. `encodeFuses` returns a `Result`;
 * `encodeFusesUnsafe` throws its `InputError`. Both APIs export the same helpers and write constructors.
 *
 * @stability stable
 * @since 1.3.0
 */
import { dual } from "effect/Function"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import { run } from "./internal/run.ts"
import * as internal from "./internal/wrapper/fuses.ts"
import * as reads from "./internal/wrapper/getFuses.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * The single fuses of the NameWrapper in ens-contracts v1.7.0, as bits. The masks `parentControlled` and
 * `userSettable`, and `canDoEverything` (no fuse), are left out.
 *
 * **Example** (A fuse bit)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.fuses.cannotUnwrap // => 1
 * Wrapper.fuses.parentCannotControl // => 65536
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const fuses: {
  readonly cannotUnwrap: 1
  readonly cannotBurnFuses: 2
  readonly cannotTransfer: 4
  readonly cannotSetResolver: 8
  readonly cannotSetTtl: 16
  readonly cannotCreateSubdomain: 32
  readonly cannotApprove: 64
  readonly parentCannotControl: 65536
  readonly isDotEth: 131072
  readonly canExtendExpiry: 262144
} = internal.table

/**
 * The name of a NameWrapper fuse.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Fuse = keyof typeof fuses

/**
 * The fuse mask with every fuse in `names` burned.
 *
 * **Details**
 *
 * Fails with `InputError` (`InvalidFuses`) for a name the table does not define. Whether the NameWrapper lets a
 * caller burn a fuse is the write's check, not this one's.
 *
 * **Example** (Building a fuse mask)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.getOrThrow(Wrapper.encodeFuses(["cannotUnwrap", "cannotSetResolver"])) // => 9
 * Result.getOrThrow(Wrapper.encodeFuses([])) // => 0
 * Result.isFailure(Wrapper.encodeFuses(["cannotFly"] as never)) // => true
 * ```
 *
 * @see encodeFusesUnsafe
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const encodeFuses = (names: ReadonlyArray<Fuse>): Result.Result<number, InputError.InputError> =>
  internal.encode(names)

/**
 * The fuse mask with every fuse in `names` burned, throwing for a name the table does not define.
 *
 * **Gotchas**
 *
 * - Throws `InputError` (`InvalidFuses`) for an unknown name.
 *
 * **Example** (Locking a name)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.encodeFusesUnsafe(["parentCannotControl", "cannotUnwrap"]) // => 65537
 * ```
 *
 * @see encodeFuses
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const encodeFusesUnsafe = (names: ReadonlyArray<Fuse>): number => Result.getOrThrow(encodeFuses(names))

/**
 * Checks whether a fuse mask has every fuse in `names` burned.
 *
 * **Details**
 *
 * A name the table does not define is never burned.
 *
 * **Example** (Checking fuses)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 * import { pipe } from "effect"
 *
 * const mask = Wrapper.fuses.cannotUnwrap | Wrapper.fuses.parentCannotControl
 *
 * Wrapper.hasFuse(mask, "cannotUnwrap") // => true
 * Wrapper.hasFuse(mask, ["cannotUnwrap", "cannotTransfer"]) // => false
 * pipe(mask, Wrapper.hasFuse("parentCannotControl")) // => true
 * ```
 *
 * @stability stable
 * @category predicates
 * @since 1.3.0
 */
export const hasFuse: {
  (names: Fuse | ReadonlyArray<Fuse>): (self: number) => boolean
  (self: number, names: Fuse | ReadonlyArray<Fuse>): boolean
} = dual(2, internal.has)

/**
 * The names of the fuses a mask has burned, in the order of the table.
 *
 * **Details**
 *
 * Bits the table does not define are left out; `getFuses` reports them as `unknownFuses`.
 *
 * **Example** (Reading a fuse mask)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.decodeFuses(65537) // => ["cannotUnwrap", "parentCannotControl"]
 * Wrapper.decodeFuses(0) // => []
 * ```
 *
 * @stability stable
 * @category converting
 * @since 1.3.0
 */
export const decodeFuses = (mask: number): ReadonlyArray<Fuse> => internal.decode(mask)

/**
 * What the NameWrapper holds for a wrapped name, as its `getData` reads it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Data {
  /**
   * The token's holder; `null` once the name expired after its parent gave up control (`parentCannotControl`). A
   * parent-controlled name keeps its holder past its expiry.
   */
  readonly owner: Address | null
  /** The burned fuses as a mask. The NameWrapper reads every fuse as unburned once the name expires. */
  readonly fuses: number
  /** The names of the burned fuses, in the order of `fuses`. */
  readonly burned: ReadonlyArray<Fuse>
  /** Burned bits that no fuse names, such as an owner's own flags. `0` when there are none. */
  readonly unknownFuses: number
  /**
   * When the NameWrapper expires the name, in seconds since the epoch: a `.eth` second-level name's registrar expiry
   * plus its 90-day grace period, a subname's own, at most its parent's. `null` when it has none. It is what the
   * NameWrapper last recorded: after a renewal that skipped the NameWrapper it lags until `Wrapper.sync`.
   */
  readonly expiry: bigint | null
  /** The chain whose NameWrapper holds the name: the client's ENS chain, or Linea for a Linea name. */
  readonly chainId: number
}

/**
 * Types of `Wrapper.getFuses`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getFuses {
  /**
   * What `Wrapper.getFuses` reads: the name, and the block to read it at.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }

  /**
   * Options for `Wrapper.getFuses`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = Parameters & {
    /** Aborts the read: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }
}

/**
 * Reads a wrapped name's holder, fuses and expiry from the NameWrapper that holds it.
 *
 * **Details**
 *
 * - Returns `null` when no NameWrapper holds the name: the ENS registry's owner of the name is not the NameWrapper.
 * - A Linea name is read from Linea Names' NameWrapper, on Linea.
 * - An expired name reads with no fuses. Its holder stays unless it was emancipated.
 *
 * **Example** (Reading a name's fuses)
 *
 * ```ts
 * import { Ensforge, Wrapper } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const data = await Wrapper.getFuses(ens, { name: "nick.eth" })
 * console.log(data?.burned, data?.expiry)
 * ```
 *
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getFuses = (ens: Ensforge.Ensforge, options: getFuses.Options): Promise<Data | null> =>
  run(reads.getFuses(ens, options), options)

/**
 * What planning a `Wrapper` write fails with.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type WriteErrorType =
  | InputError.InputError
  | NameError.NameError
  | AuthorizationError.AuthorizationError
  | ConfigError.ConfigError
  | WalletError.WalletError

/**
 * Types of `Wrapper.wrap`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace wrap {
  /**
   * What `Wrapper.wrap` wraps.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /**
     * An unwrapped ENSv1 name. Every label must be known (not `[labelhash]`) and at most 255 bytes, as the NameWrapper
     * stores them; `InputError` (`InvalidName`) otherwise.
     */
    readonly name: string
    /** Who holds the wrapped name. Its current holder by default, so an operator wraps it for the holder. */
    readonly owner?: Address | undefined
    /**
     * Owner-controlled fuses to burn while wrapping: `.eth` second-level names only. Any of them needs `cannotUnwrap`
     * too.
     */
    readonly fuses?: ReadonlyArray<Fuse> | undefined
    /** A resolver to set while wrapping. The name keeps its resolver by default. */
    readonly resolver?: Address | undefined
  }
}

/**
 * Wraps an ENSv1 name in the NameWrapper.
 *
 * **Details**
 *
 * - A `.eth` second-level name is wrapped in one call: its registrar token is sent to the NameWrapper with the
 *   wrapping data. Its registrant, or an account the registrant approved on the registrar, sends it.
 * - Any other name is wrapped by its registry owner or an operator. The NameWrapper takes the registry record, so the
 *   owner must approve the NameWrapper in the registry: when it has not, the plan adds that approval
 *   (`setApprovalForAll`) for the owner, and an operator fails with `AuthorizationError` (`NotApproved`).
 * - A wrapped `.eth` second-level name gets `parentCannotControl`: no parent can take it back.
 *
 * **Gotchas**
 *
 * - The NameWrapper's registry approval covers every name the owner holds in the registry.
 *
 * **Example** (Wrapping a .eth name with fuses)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.wrap({ name: "alice.eth", fuses: ["cannotUnwrap", "cannotSetResolver"] }).operation // => "Wrapper.wrap"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const wrap = (options: wrap.Options): Write.Write<void, WriteErrorType> =>
  writes.lazy(
    "Wrapper.wrap",
    options,
    () => import("./internal/wrapper/wrapPlan.ts").then((planner) => planner.wrap(options))
  ) as Write.Write<void, WriteErrorType>

/**
 * Types of `Wrapper.unwrap`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace unwrap {
  /**
   * What `Wrapper.unwrap` unwraps.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /**
     * Who holds the name once unwrapped: its registry owner, and for a `.eth` second-level name its registrant too.
     * The wrapped name's holder by default, so an operator unwraps it for the holder.
     */
    readonly owner?: Address | undefined
  }
}

/**
 * Unwraps a wrapped ENSv1 name, as its holder or an operator the holder approved.
 *
 * **Details**
 *
 * - A `.eth` second-level name returns to the registrar: `owner` becomes its registrant and registry owner.
 * - Any other name keeps its registry record, with `owner` as its registry owner.
 * - Fails with `AuthorizationError` (`FuseBurned`) once `cannotUnwrap` is burned.
 *
 * **Example** (Unwrapping a name)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.unwrap({ name: "alice.eth" }).operation // => "Wrapper.unwrap"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const unwrap = (options: unwrap.Options): Write.Write<void, WriteErrorType> =>
  writes.lazy(
    "Wrapper.unwrap",
    options,
    () => import("./internal/wrapper/plans.ts").then((planner) => planner.unwrap(options))
  ) as Write.Write<void, WriteErrorType>

/**
 * Types of `Wrapper.setFuses`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setFuses {
  /**
   * What `Wrapper.setFuses` burns.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** Owner-controlled fuses to burn. Fuses already burned stay burned. */
    readonly fuses: ReadonlyArray<Fuse>
  }
}

/**
 * Burns owner-controlled fuses on a wrapped name, as its holder or an operator.
 *
 * **Details**
 *
 * - Only an emancipated name burns them: its parent burned `parentCannotControl` (a `.eth` second-level name has it
 *   from wrapping). Any fuse but `cannotUnwrap` also needs `cannotUnwrap`. Without them the write fails with
 *   `InputError` (`InvalidFuses`), as it does for `parentCannotControl` and `canExtendExpiry`, which only the parent
 *   burns (`setChildFuses`).
 * - Fails with `AuthorizationError` (`FuseBurned`) once `cannotBurnFuses` is burned.
 *
 * **Gotchas**
 *
 * - A burned fuse cannot be restored. It lapses only when the name expires.
 *
 * **Example** (Locking a name)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.setFuses({ name: "alice.eth", fuses: ["cannotUnwrap"] }).operation // => "Wrapper.setFuses"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setFuses = (options: setFuses.Options): Write.Write<void, WriteErrorType> =>
  writes.lazy(
    "Wrapper.setFuses",
    options,
    () => import("./internal/wrapper/plans.ts").then((planner) => planner.setFuses(options))
  ) as Write.Write<void, WriteErrorType>

/**
 * Types of `Wrapper.setChildFuses`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setChildFuses {
  /**
   * What `Wrapper.setChildFuses` burns on a subname, and its new expiry. At least one of them.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** The wrapped subname. */
    readonly name: string
    /** Fuses to burn, parent-controlled ones included. */
    readonly fuses?: ReadonlyArray<Fuse> | undefined
    /**
     * The subname's expiry, in seconds since the epoch: at most the parent's, which it is capped at. Burning
     * `parentCannotControl` sets the parent's by default; otherwise the subname keeps its own.
     */
    readonly expiry?: bigint | undefined
  }
}

/**
 * Burns fuses on a wrapped subname and sets its expiry, as the parent's holder or an operator.
 *
 * **Details**
 *
 * - Burning `parentCannotControl` emancipates the subname: the parent can no longer replace it or burn its fuses. It
 *   and `canExtendExpiry` need `cannotUnwrap` burned on the parent first, else `InputError` (`InvalidFuses`).
 * - An emancipated subname takes a new expiry but no more fuses from its parent: `AuthorizationError` (`FuseBurned`).
 * - The NameWrapper never shortens an expiry, and caps it at the parent's.
 * - An expired subname needs an expiry in the future with its fuses, else `InputError` (`InvalidExpiry`): the
 *   NameWrapper clears an expired name's fuses.
 * - A `.eth` second-level name has no parent that burns fuses: `NameError` (`UnsupportedProtocol`).
 *
 * **Example** (Emancipating a subname)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * const write = Wrapper.setChildFuses({ name: "app.alice.eth", fuses: ["parentCannotControl"] })
 *
 * write.operation // => "Wrapper.setChildFuses"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setChildFuses = (options: setChildFuses.Options): Write.Write<void, WriteErrorType> =>
  writes.lazy(
    "Wrapper.setChildFuses",
    options,
    () => import("./internal/wrapper/plans.ts").then((planner) => planner.setChildFuses(options))
  ) as Write.Write<void, WriteErrorType>

/**
 * Types of `Wrapper.sync`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace sync {
  /**
   * The names `Wrapper.sync` syncs.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    /** Wrapped `.eth` second-level names, such as `alice.eth`. */
    readonly names: ReadonlyArray<string>
  }
}

/**
 * Sets the NameWrapper's expiry of wrapped `.eth` names to their registrar expiry plus the grace period, through
 * ENSv2's ETHRenewerV1 (`syncWrapper`).
 *
 * **Details**
 *
 * - A name renewed through a controller that skips the NameWrapper, such as the 2020 one, keeps an older NameWrapper
 *   expiry: the NameWrapper may read it as expired, with no holder and no fuses, while the registrar still holds it.
 *   Syncing restores its holder and fuses.
 * - It clears the `wrapper-out-of-sync` blocker of `Migration.get` and `Migration.migrate`. Send it, wait for it, then
 *   migrate. `Migration.migrate` does not sync by itself: once the old NameWrapper expiry passes, the NameWrapper
 *   hides the owner and fuses a migration is planned from until the sync lands.
 * - A renewal through `Registration.renew` syncs the name as well. Syncing a name already in sync changes nothing.
 * - Any account may send it, for any number of names in one call.
 * - Each name must be a wrapped `.eth` second-level name not past its grace period: another kind of name fails with
 *   `InputError` (`InvalidName`), and an unwrapped or expired one with `NameError`.
 * - It needs a deployment with ENSv2: `ConfigError` (`UnsupportedOnDeployment`) otherwise.
 *
 * **Example** (Syncing a NameWrapper expiry)
 *
 * ```ts import.meta.vitest
 * import { Wrapper } from "@ensforge/sdk"
 *
 * Wrapper.sync({ names: ["alice.eth", "bob.eth"] }).operation // => "Wrapper.sync"
 * ```
 *
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const sync = (options: sync.Options): Write.Write<void, WriteErrorType> =>
  writes.lazy(
    "Wrapper.sync",
    options,
    () => import("./internal/wrapper/plans.ts").then((planner) => planner.sync(options))
  ) as Write.Write<void, WriteErrorType>
