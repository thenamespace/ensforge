/**
 * Hooks that read what accounts may do to names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as Permission from "@ensforge/sdk/effect/Permission"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePermission from "@ensforge/sdk/Permission"

import * as PermissionReads from "./PermissionReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads what an account may do to a name: the operations it may perform and the records it may set, on ENSv1 or
 * ENSv2.
 *
 * @see `Permission.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePermissions = (
  options: PromisePermission.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<Permission.Summary, EnsforgeError.EnsforgeError> => useRead(PermissionReads.get, options, config)

/**
 * Reads who may do what with a name, and why: each action's rule and holders, and the answer for `account`.
 *
 * @see `Permission.explain`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePermissionExplanation = (
  options: PromisePermission.explain.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<Permission.Explanation, EnsforgeError.EnsforgeError> => useRead(PermissionReads.explain, options, config)
