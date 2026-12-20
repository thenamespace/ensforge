/**
 * Hooks that read names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as Name from "@ensforge/sdk/effect/Name"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseName from "@ensforge/sdk/Name"

import * as NameReads from "./NameReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads a name's state: owner, manager, expiry, resolver and registry, on ENSv1 or ENSv2.
 *
 * @see `Name.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useName = (
  options: PromiseName.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<Name.State, EnsforgeError.EnsforgeError> => useRead(NameReads.get, options, config)
