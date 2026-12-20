/**
 * The reads of HCA session keys (the sdk's `HcaSession` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as HcaSession from "@ensforge/sdk/effect/HcaSession"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromiseHcaSession from "@ensforge/sdk/HcaSession"

import * as Read from "./Read.ts"

/**
 * Reads whether a stored session can still be used.
 *
 * **Details**
 *
 * The `Read` of `HcaSession.getStatus` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"HcaSession.getStatus"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getStatus: Read.Read<
  PromiseHcaSession.getStatus.Parameters,
  PromiseHcaSession.getStatus.Value,
  EnsforgeError.EnsforgeError
> = Read.make({ key: "HcaSession.getStatus", run: HcaSession.getStatus })

/**
 * Reads whether a session's policy allows calls.
 *
 * **Details**
 *
 * The `Read` of `HcaSession.checkCalls` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"HcaSession.checkCalls"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const checkCalls: Read.Read<PromiseHcaSession.checkCalls.Parameters, void, EnsforgeError.EnsforgeError> = Read
  .make({ key: "HcaSession.checkCalls", run: HcaSession.checkCalls })
