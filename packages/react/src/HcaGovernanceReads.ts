/**
 * The reads of HCA governance (the sdk's `HcaGovernance` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as HcaGovernance from "@ensforge/sdk/effect/HcaGovernance"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseHcaGovernance from "@ensforge/sdk/HcaGovernance"

import * as Read from "./Read.ts"

/**
 * Reads the governance of an HCA implementation.
 *
 * **Details**
 *
 * The `Read` of `HcaGovernance.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"HcaGovernance.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<
  PromiseHcaGovernance.get.Parameters,
  PromiseHcaGovernance.get.Value,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "HcaGovernance.get", run: HcaGovernance.get })
