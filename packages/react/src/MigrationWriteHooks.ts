/**
 * Hooks that migrate names to ENSv2.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import * as EffectWrite from "@ensforge/sdk/effect/Write"
import * as Migration from "@ensforge/sdk/Migration"
import type * as Write from "@ensforge/sdk/Write"

import { useWriteAtom } from "./internal/useWriteAtom.ts"
import type * as WriteAtom from "./internal/writeAtom.ts"
import type { WriteConfig, WriteResult } from "./WriteHooks.ts"

const migrate: WriteAtom.Sender<
  Migration.migrate.Options,
  Write.Write.Result<Migration.Output>,
  Write.send.ErrorType<Write.Write<Migration.Output, Migration.migrate.ErrorType>>
> = {
  run: (options, sendOptions) => EffectWrite.send(Migration.migrate(options), sendOptions),
  sent: (result) => result
}

/**
 * Migrates a name from ENSv1 to ENSv2.
 *
 * @see `Migration.migrate`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const useMigrate = (
  config?: WriteConfig | undefined
): WriteResult<
  Migration.migrate.Options,
  Write.Write.Result<Migration.Output>,
  Write.send.ErrorType<Write.Write<Migration.Output, Migration.migrate.ErrorType>>
> => useWriteAtom(config?.client, migrate)
