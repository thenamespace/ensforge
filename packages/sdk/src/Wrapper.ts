/**
 * The ENSv1 NameWrapper: its fuses by name, and fuse masks built from and read as fuse names.
 *
 * **Details**
 *
 * A fuse is a bit that, once burned, restricts what can be done with a wrapped name until the wrapper's expiry. The
 * low 16 bits are fuses the owner burns, the high 16 bits fuses the parent burns. `encodeFuses` returns a `Result`;
 * `encodeFusesUnsafe` throws its `InputError`. Both APIs export the same values.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Arr from "effect/Array"
import { dual } from "effect/Function"
import * as Option from "effect/Option"
import * as Result from "effect/Result"

import * as InputError from "./InputError.ts"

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
} = {
  cannotUnwrap: Fuses.nameWrapper.cannotUnwrap,
  cannotBurnFuses: Fuses.nameWrapper.cannotBurnFuses,
  cannotTransfer: Fuses.nameWrapper.cannotTransfer,
  cannotSetResolver: Fuses.nameWrapper.cannotSetResolver,
  cannotSetTtl: Fuses.nameWrapper.cannotSetTtl,
  cannotCreateSubdomain: Fuses.nameWrapper.cannotCreateSubdomain,
  cannotApprove: Fuses.nameWrapper.cannotApprove,
  parentCannotControl: Fuses.nameWrapper.parentCannotControl,
  isDotEth: Fuses.nameWrapper.isDotEth,
  canExtendExpiry: Fuses.nameWrapper.canExtendExpiry
}

/**
 * The name of a NameWrapper fuse.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Fuse = keyof typeof fuses

const isFuse = (name: string): name is Fuse => Object.hasOwn(fuses, name)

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
export const encodeFuses = (names: ReadonlyArray<Fuse>): Result.Result<number, InputError.InputError> => {
  const unknown = Arr.findFirst(names, (name) => !isFuse(name))
  if (Option.isSome(unknown)) {
    return Result.fail(new InputError.InputError({ reason: new InputError.InvalidFuses({ input: unknown.value }) }))
  }

  return Result.succeed(Arr.reduce(names, 0, (mask, name) => mask | fuses[name]))
}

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
} = dual(
  2,
  (self: number, names: Fuse | ReadonlyArray<Fuse>): boolean =>
    Arr.every(
      typeof names === "string" ? [names] : names,
      (name) => isFuse(name) && (self & fuses[name]) === fuses[name]
    )
)

/**
 * The names of the fuses a mask has burned, in the order of the table.
 *
 * **Details**
 *
 * Bits the table does not define are left out: compare `encodeFuses(decodeFuses(mask))` with the mask to find them.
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
export const decodeFuses = (mask: number): ReadonlyArray<Fuse> =>
  Arr.filter(Object.keys(fuses), (name): name is Fuse => isFuse(name) && (mask & fuses[name]) === fuses[name])
