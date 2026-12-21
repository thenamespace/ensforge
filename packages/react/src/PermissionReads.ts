/**
 * The reads of what accounts may do to names (the sdk's `Permission` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Permission from "@ensforge/sdk/effect/Permission"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePermission from "@ensforge/sdk/Permission"

import * as Read from "./Read.ts"

/**
 * Reads whether an account may perform an operation on a name.
 *
 * **Details**
 *
 * The `Read` of `Permission.check` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Permission.check"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const check: Read.Read<PromisePermission.check.Parameters, Permission.Check, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Permission.check", run: Permission.check })

/**
 * Reads what an account may do to a name.
 *
 * **Details**
 *
 * The `Read` of `Permission.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Permission.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromisePermission.get.Parameters, Permission.Summary, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Permission.get", run: Permission.get })

/**
 * Reads who may do what with a name, and why.
 *
 * **Details**
 *
 * The `Read` of `Permission.explain` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Permission.explain"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const explain: Read.Read<
  PromisePermission.explain.Parameters,
  Permission.Explanation,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Permission.explain", run: Permission.explain })
