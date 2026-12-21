/**
 * The reads of the ENSv1 name wrapper (the sdk's `Wrapper` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Wrapper from "@ensforge/sdk/effect/Wrapper"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseWrapper from "@ensforge/sdk/Wrapper"

import * as Read from "./Read.ts"

/**
 * Reads a wrapped name's fuses and expiry.
 *
 * **Details**
 *
 * The `Read` of `Wrapper.getFuses` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Wrapper.getFuses"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getFuses: Read.Read<PromiseWrapper.getFuses.Parameters, Wrapper.Data | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Wrapper.getFuses", run: Wrapper.getFuses })
