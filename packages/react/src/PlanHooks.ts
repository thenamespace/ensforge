/**
 * Hooks that read write plans.
 *
 * @stability stable
 * @since 1.3.0
 */
"use client"
// @barrel-flat

import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as PromisePlan from "@ensforge/sdk/Plan"

import * as PlanReads from "./PlanReads.ts"
import { type ReadConfig, type ReadResult, useRead } from "./ReadHooks.ts"

/**
 * Reads what sending a plan would change, before anyone signs it: each name's fields, records and roles before and
 * after, and the primary names that change.
 *
 * **Details**
 *
 * Pass the plan `usePrepare` or `Write.prepare` returned. `undefined` options read nothing, so the hook can wait for
 * the plan.
 *
 * **Example** (What a record write changes)
 *
 * ```ts
 * import { usePrepare, usePreview } from "@ensforge/react"
 * import { Records } from "@ensforge/sdk"
 *
 * const { data: plan } = usePrepare(Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } }))
 * const { data: preview } = usePreview(plan === undefined ? undefined : { plan })
 * preview?.changes.map((change) => change.field)
 * ```
 *
 * @see `Plan.preview`
 * @stability stable
 * @category hooks
 * @since 1.3.0
 */
export const usePreview = (
  options: PromisePlan.preview.Parameters | undefined,
  config?: ReadConfig | undefined
): ReadResult<PromisePlan.Preview, EnsforgeError.EnsforgeError> => useRead(PlanReads.preview, options, config)
