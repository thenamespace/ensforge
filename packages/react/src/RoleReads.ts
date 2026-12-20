/**
 * The reads of ENSv2 roles (the sdk's `Role` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Role from "@ensforge/sdk/effect/Role"
import type * as PromiseRole from "@ensforge/sdk/Role"

import * as Read from "./Read.ts"

/**
 * Reads the roles an account holds on a name or resource.
 *
 * **Details**
 *
 * The `Read` of `Role.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Role.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseRole.get.Parameters, Role.Assignment, PromiseRole.get.ErrorType> = Read.make({
  key: "Role.get",
  run: Role.get
})
