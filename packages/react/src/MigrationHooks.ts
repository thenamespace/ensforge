/**
 * Hooks that read migrations from ENSv1 to ENSv2.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseMigration from "@ensforge/sdk/Migration"

import * as MigrationReads from "./MigrationReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads whether a name can migrate from ENSv1 to ENSv2, and what blocks it.
 *
 * @see `Migration.get`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useMigrationStatus = (
  options: PromiseMigration.get.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<PromiseMigration.get.Value, EnsforgeError.EnsforgeError> => useRead(MigrationReads.get, options, config)
