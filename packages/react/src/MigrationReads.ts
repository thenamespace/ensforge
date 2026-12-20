/**
 * The reads of migrations from ENSv1 to ENSv2 (the sdk's `Migration` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Migration from "@ensforge/sdk/effect/Migration"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseMigration from "@ensforge/sdk/Migration"

import * as Read from "./Read.ts"

/**
 * Reads whether a name can migrate to ENSv2, and what blocks it.
 *
 * **Details**
 *
 * The `Read` of `Migration.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Migration.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseMigration.get.Parameters, PromiseMigration.get.Value, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Migration.get", run: Migration.get })
