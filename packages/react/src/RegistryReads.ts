/**
 * The reads of ENSv2 registries (the sdk's `Registry` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Registry from "@ensforge/sdk/effect/Registry"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseRegistry from "@ensforge/sdk/Registry"

import * as Read from "./Read.ts"

/**
 * Reads a registry and what it can do.
 *
 * **Details**
 *
 * The `Read` of `Registry.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Registry.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseRegistry.get.Parameters, Registry.Info | null, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Registry.get", run: Registry.get })
