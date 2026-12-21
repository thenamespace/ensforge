/**
 * The reads of write plans (the sdk's `Plan` module) as `Read` values, for `useRead`, `Prefetch.read` and
 * `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Plan from "@ensforge/sdk/effect/Plan"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePlan from "@ensforge/sdk/Plan"

import * as Read from "./Read.ts"

/**
 * Reads what sending a plan would change, before anyone signs it.
 *
 * **Details**
 *
 * The `Read` of `Plan.preview` in `@ensforge/sdk/effect`, keyed by its span name, `"Plan.preview"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const preview: Read.Read<PromisePlan.preview.Parameters, Plan.Preview, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Plan.preview", run: Plan.preview })
