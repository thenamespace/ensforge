/**
 * The fuses of the ENSv1 NameWrapper: bits that restrict what can be done with a wrapped name, once burned.
 *
 * **Example** (Checking a burned fuse)
 *
 * ```ts import.meta.vitest
 * import { Fuses } from "@ensforge/contracts"
 *
 * const fuses = Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.parentCannotControl
 * const unwrappable = (fuses & Fuses.nameWrapper.cannotUnwrap) === 0
 *
 * unwrappable // => false
 * ```
 *
 * @stability stable
 * @since 1.3.0
 */

/**
 * The fuse values of `INameWrapper` in ens-contracts v1.7.0. The low 16 bits are owner-controlled fuses, the high 16
 * bits parent-controlled ones.
 *
 * **Details**
 *
 * `parentControlled` and `userSettable` are masks, not fuses: the bits a parent may burn, and the bits an owner may
 * burn with `setFuses`.
 *
 * @see https://github.com/ensdomains/ens-contracts/blob/9b034936a42f462fc04bc0a929a419ede5e18d59/contracts/wrapper/INameWrapper.sol
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const nameWrapper = {
  canDoEverything: 0,
  cannotUnwrap: 1,
  cannotBurnFuses: 2,
  cannotTransfer: 4,
  cannotSetResolver: 8,
  cannotSetTtl: 16,
  cannotCreateSubdomain: 32,
  cannotApprove: 64,
  parentCannotControl: 0x00010000,
  isDotEth: 0x00020000,
  canExtendExpiry: 0x00040000,
  parentControlled: 0xffff0000,
  userSettable: 0xfffdffff
} as const

/**
 * One value of {@link nameWrapper}.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Fuse = (typeof nameWrapper)[keyof typeof nameWrapper]
