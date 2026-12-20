/**
 * The reads of primary names (the sdk's `PrimaryName` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as PrimaryName from "@ensforge/sdk/effect/PrimaryName"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePrimaryName from "@ensforge/sdk/PrimaryName"

import * as Read from "./Read.ts"

/**
 * Reads the primary name of an address, verified against its forward address.
 *
 * **Details**
 *
 * The `Read` of `PrimaryName.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"PrimaryName.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromisePrimaryName.get.Parameters, string | null, EnsforgeError.EnsforgeError> = Read.make({
  key: "PrimaryName.get",
  run: PrimaryName.get
})

/**
 * Reads the primary names of many addresses, each verified against its forward address, aligned with the addresses.
 *
 * **Details**
 *
 * The `Read` of `PrimaryName.getMany` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"PrimaryName.getMany"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getMany: Read.Read<
  PromisePrimaryName.getMany.Parameters,
  ReadonlyArray<string | null>,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "PrimaryName.getMany", run: PrimaryName.getMany })
