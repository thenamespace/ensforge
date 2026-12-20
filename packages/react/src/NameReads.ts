/**
 * The reads of names (the sdk's `Name` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Name from "@ensforge/sdk/effect/Name"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseName from "@ensforge/sdk/Name"

import * as Read from "./Read.ts"

/**
 * Reads a name's state: owner, manager, expiry, resolver and registry.
 *
 * **Details**
 *
 * The `Read` of `Name.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Name.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseName.get.Parameters, Name.State, EnsforgeError.EnsforgeError> = Read.make({
  key: "Name.get",
  run: Name.get
})

/**
 * Reads where a name lives: ENSv1 or ENSv2, and which registry.
 *
 * **Details**
 *
 * The `Read` of `Name.getLocation` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Name.getLocation"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getLocation: Read.Read<
  PromiseName.getLocation.Parameters,
  Name.Location | null,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "Name.getLocation", run: Name.getLocation })

/**
 * Reads the label behind a labelhash.
 *
 * **Details**
 *
 * The `Read` of `Name.getLabel` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Name.getLabel"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getLabel: Read.Read<PromiseName.getLabel.Parameters, string | null, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Name.getLabel", run: Name.getLabel })
