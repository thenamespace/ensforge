/**
 * The reads of token and operator approvals (the sdk's `Approval` module) as `Read` values, for `useRead`,
 * `Prefetch.read` and `EnsforgeAtom.read`. Each is keyed by the sdk function's span name.
 *
 * @stability stable
 * @since 1.3.0
 */
import type * as PromiseApproval from "@ensforge/sdk/Approval"
import * as Approval from "@ensforge/sdk/effect/Approval"
import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type { Address } from "viem"

import * as Read from "./Read.ts"

/**
 * Reads whether an operator may manage every name of an owner.
 *
 * **Details**
 *
 * The `Read` of `Approval.getOperator` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Approval.getOperator"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getOperator: Read.Read<PromiseApproval.getOperator.Parameters, boolean, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Approval.getOperator", run: Approval.getOperator })

/**
 * Reads the account approved for one name's token.
 *
 * **Details**
 *
 * The `Read` of `Approval.getToken` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Approval.getToken"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getToken: Read.Read<PromiseApproval.getToken.Parameters, Address | null, EnsforgeError.EnsforgeError> =
  Read.make({ key: "Approval.getToken", run: Approval.getToken })

/**
 * Reads whether a delegate may manage a name's records.
 *
 * **Details**
 *
 * The `Read` of `Approval.getDelegate` in `@ensforge/sdk/effect`, keyed by its span name,
 * `"Approval.getDelegate"`.
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const getDelegate: Read.Read<PromiseApproval.getDelegate.Parameters, boolean, EnsforgeError.EnsforgeError> = Read
  .make({ key: "Approval.getDelegate", run: Approval.getDelegate })
