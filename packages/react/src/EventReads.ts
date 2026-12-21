/**
 * The reads of ENS events (the sdk's `Event` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Event from "@ensforge/sdk/effect/Event"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseEvent from "@ensforge/sdk/Event"

import * as Read from "./Read.ts"

/**
 * Reads the ENS events of a block range.
 *
 * **Details**
 *
 * The `Read` of `Event.get` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Event.get"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const get: Read.Read<PromiseEvent.get.Parameters, ReadonlyArray<Event.Event>, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Event.get", run: Event.get })
