/**
 * Hooks that read primary names.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePrimaryName from "@ensforge/sdk/PrimaryName"

import * as PrimaryNameReads from "./PrimaryNameReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads the primary name of an address, verified against the name's forward address: `null` when it has none, or
 * when the name does not point back.
 *
 * **Details**
 *
 * - A write that changes the returned name, such as its address record, reads it again.
 *
 * @see `PrimaryName.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePrimaryName = (
  options: PromisePrimaryName.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<string | null, EnsforgeError.EnsforgeError> => useRead(PrimaryNameReads.get, options, config)

/**
 * Reads the primary names of many addresses at once, aligned with `addresses`: `null` for an address without one.
 *
 * **Details**
 *
 * - A write that changes one of the addresses or returned names reads them again.
 *
 * @see `PrimaryName.getMany`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePrimaryNames = (
  options: PromisePrimaryName.getMany.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<ReadonlyArray<string | null>, EnsforgeError.EnsforgeError> =>
  useRead(PrimaryNameReads.getMany, options, config)
