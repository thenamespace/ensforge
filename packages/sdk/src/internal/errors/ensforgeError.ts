import * as Arr from "effect/Array"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { version as packageVersion } from "../version.ts"
import { redactUrls } from "./redact.ts"

// What every error family shares, kept apart from `EnsforgeError.ts`: that module's union names every family, so
// the families can't import it at runtime.

/**
 * The marker every error family carries. Not internal: each family's declaration uses it as a property key.
 */
export const TypeId = "~@ensforge/sdk/EnsforgeError" as const

/** @internal */
export const isEnsforgeError = (u: unknown): u is EnsforgeError.EnsforgeError => Predicate.hasProperty(u, TypeId)

// The error pages live under one fixed origin, as viem's do.
const docsOrigin = "https://ensforge.com"

/** @internal */
export const version = `@ensforge/sdk@${packageVersion}`

/**
 * A reason's message: its summary, then the detail when there is one.
 *
 * @internal
 */
export const withDetail = (summary: string, detail: string | undefined): string =>
  detail === undefined ? summary : `${summary}: ${detail}`

/**
 * How an invalid input reads in a message: strings quoted, everything else as text.
 *
 * @internal
 */
export const describeInput = (input: unknown): string =>
  Predicate.isString(input) ? JSON.stringify(input) : Predicate.isBigInt(input) ? `${input}n` : String(input)

/**
 * The reason's section on its family's reference page. Codes repeat across families (`RECORDS_UNKNOWN` is an input and a
 * migration reason), so the family and the reason's tag, not the code, name the page.
 *
 * @internal
 */
export const docsPath = (family: string, tag: string): string => `/docs/reference/sdk/${family}#${tag.toLowerCase()}`

/** @internal */
export const docsUrl = (family: string, tag: string): string => `${docsOrigin}${docsPath(family, tag)}`

/**
 * The message of a reason's cause, URLs redacted: viem's `shortMessage`, else the first line of its message.
 *
 * @internal
 */
export const details = (reason: { readonly cause?: unknown }): string | undefined => {
  const { cause } = reason
  if (!Predicate.isError(cause)) return undefined

  const text = Predicate.hasProperty(cause, "shortMessage") && Predicate.isString(cause.shortMessage)
    ? cause.shortMessage
    : cause.message.split("\n")[0] ?? ""

  return text === "" ? undefined : redactUrls(text)
}

/** @internal */
export interface Described extends EnsforgeError.Context {
  readonly docsUrl: string
  readonly reason: {
    readonly code: string
    readonly hint: string
    readonly message: string
    readonly cause?: unknown
  }
}

/**
 * The lines under a family's summary, as viem prints `metaMessages`: what to do, then where it happened.
 *
 * @internal
 */
export const metaMessages = (error: Described): ReadonlyArray<string> =>
  Arr.filter(
    [
      `Hint: ${error.reason.hint}`,
      `Code: ${error.reason.code}`,
      error.operation === undefined ? undefined : `Operation: ${error.operation}`,
      error.ensName === undefined ? undefined : `Name: ${error.ensName}`,
      error.chainId === undefined ? undefined : `Chain: ${error.chainId}`,
      error.account === undefined ? undefined : `Account: ${error.account}`,
      error.contract === undefined ? undefined : `Contract: ${error.contract}`,
      error.functionName === undefined ? undefined : `Function: ${error.functionName}`,
      error.planId === undefined ? undefined : `Plan: ${error.planId}`,
      error.step === undefined ? undefined : `Step: ${error.step}`,
      `Docs: ${error.docsUrl}`,
      `Version: ${version}`
    ],
    Predicate.isNotUndefined
  )

/**
 * A family's full message: the summary, the cause's message, then the meta lines, in viem's layout.
 *
 * @internal
 */
export const render = (error: Described): string => {
  const cause = details(error.reason)

  return Arr.join(
    [error.reason.message, ...(cause === undefined ? [] : [`Details: ${cause}`]), "", ...metaMessages(error)],
    "\n"
  )
}
