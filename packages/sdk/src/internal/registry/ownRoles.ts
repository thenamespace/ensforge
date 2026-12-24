import * as Arr from "effect/Array"
import * as Result from "effect/Result"

const nybbles = Arr.makeBy(64, (index) => BigInt(index * 4))
const one = BigInt(1)

/**
 * The roles each account holds on a name itself, from what the registry reads for it. An operator the owner approved
 * reads with the owner's roles merged in (`PermissionedRegistry._getRoles`); the assignee counts tell whether it holds
 * those too.
 *
 * **Details**
 *
 * `counts` has the number of holders of each role in the role's own nybble, as `getAssigneeCount` returns it. The
 * accounts must add up to it, else it fails with `"unlisted"`: another account holds a role. `"ambiguous"` means some
 * but not all of several operators hold a role the owner holds, which the chain does not tell apart.
 *
 * @internal
 */
export const ownRoles = (options: {
  readonly read: ReadonlyArray<bigint>
  readonly operators: ReadonlyArray<boolean>
  readonly ownerRoles: bigint
  readonly counts: bigint
}): Result.Result<ReadonlyArray<bigint>, "unlisted" | "ambiguous"> => {
  const { counts, operators, ownerRoles, read } = options
  const own = Arr.map(read, (roles, index) => operators[index] === true ? roles & ~ownerRoles : roles)

  let shared = BigInt(0)
  for (const shift of nybbles) {
    const holds = (roles: bigint) => ((roles >> shift) & one) === one
    const missing = Number((counts >> shift) & BigInt(0xf)) - Arr.filter(own, holds).length
    if (missing === 0) continue

    const merged = holds(ownerRoles) ? Arr.filter(operators, (operator) => operator).length : 0
    if (missing < 0 || missing > merged) return Result.fail("unlisted")
    if (missing < merged) return Result.fail("ambiguous")
    shared |= one << shift
  }

  return Result.succeed(Arr.map(own, (roles, index) => operators[index] === true ? roles | shared : roles))
}
