/**
 * The union of every error ensforge raises, and what all of them share.
 *
 * **Details**
 *
 * ensforge has one error class per failure family (`ChainError`, `NameError`, …), each with a tagged `reason` for
 * the specific failure. Promise functions reject with these errors, and Effect functions fail with the same
 * instances. This module holds the union, the fields every family shares with viem's `BaseError`, the context
 * fields, and a guard that recognises every family.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

import type { AuthorizationError } from "./AuthorizationError.ts"
import type { ChainError } from "./ChainError.ts"
import type { ConfigError } from "./ConfigError.ts"
import type { DnsError } from "./DnsError.ts"
import type { GatewayError } from "./GatewayError.ts"
import type { HcaError } from "./HcaError.ts"
import type { IndexerError } from "./IndexerError.ts"
import type { InputError } from "./InputError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"
import type { MigrationError } from "./MigrationError.ts"
import type { NameError } from "./NameError.ts"
import type { PlanError } from "./PlanError.ts"
import type { RegistrationError } from "./RegistrationError.ts"
import type { ResolverError } from "./ResolverError.ts"
import type { WalletError } from "./WalletError.ts"

/**
 * Marks every ensforge error, whichever copy of the package created it.
 *
 * **Details**
 *
 * The marker is a string rather than a symbol, so errors from a duplicate copy of `@ensforge/sdk` (two versions in
 * one dependency tree) are still recognised.
 *
 * @stability stable
 * @category type IDs
 * @since 1.3.0
 */
export const TypeId: "~@ensforge/sdk/EnsforgeError" = internal.TypeId

/**
 * Any error ensforge raises.
 *
 * **Details**
 *
 * Narrow it on the family's `_tag` and the reason's `_tag`, with the family guards (`ChainError.isChainError`), or
 * with `Effect.catchTag` and `Effect.catchReason` in the Effect API. Tags and codes only change in a major release.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type EnsforgeError =
  | AuthorizationError
  | ChainError
  | ConfigError
  | DnsError
  | GatewayError
  | HcaError
  | IndexerError
  | InputError
  | MigrationError
  | NameError
  | PlanError
  | RegistrationError
  | ResolverError
  | WalletError

/**
 * The stable code of every reason, such as `"NAME_EXPIRED"`: what logs, analytics and documentation key on.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Code = EnsforgeError["code"]

/**
 * The fields every ensforge error shares with viem's `BaseError`, so code written for viem errors reads ensforge
 * errors the same way, plus what to do about it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Fields {
  /** The reason's stable code, such as `"RPC_TIMEOUT"`. */
  readonly code: string
  /** What to do about it. */
  readonly hint: string
  /** Whether the same call can succeed when retried, such as after a timeout. */
  readonly isRetryable: boolean
  /** One sentence saying what failed. */
  readonly shortMessage: string
  /** The message of the underlying cause, such as viem's, with URLs redacted. */
  readonly details: string | undefined
  /** The path of the error's page in ensforge's documentation, as `/docs/reference/sdk/<Family>#<reason>`. */
  readonly docsPath: string
  /** The full URL of the error's page. */
  readonly docsUrl: string
  /** The lines under the summary: the hint, the code, where it happened, the docs page and the version. */
  readonly metaMessages: ReadonlyArray<string>
  /** The package and version that raised the error, as `@ensforge/sdk@<version>`. */
  readonly version: string
}

/**
 * Where an error happened, as far as the call knows. Every family accepts these fields.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Context {
  /** The public function that failed, such as `"Write.send"`. */
  readonly operation?: string | undefined
  /** The ENS name the call was made with. (`name` is the error class's name, as on every `Error`.) */
  readonly ensName?: string | undefined
  /** The chain the failing request went to. */
  readonly chainId?: number | undefined
  /** The account that signed or was checked. */
  readonly account?: Address | undefined
  /** The contract that reverted or was called. */
  readonly contract?: Address | undefined
  /** The contract function that reverted or was called. */
  readonly functionName?: string | undefined
  /** The saved plan a failed write belongs to; pass it to `Write.resume`. */
  readonly planId?: string | undefined
  /** The plan step that failed. */
  readonly step?: string | undefined
}

/**
 * The fields every reason accepts besides its own: a detail appended to its message, and the failure behind it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface ReasonFields {
  /** More about this occurrence, appended to the reason's summary. */
  readonly detail?: string | undefined
  /** The failure behind it, such as viem's error. */
  readonly cause?: unknown
}

/**
 * Checks whether a value is an ensforge error of any family.
 *
 * **Details**
 *
 * Works across duplicate copies of the package, where `instanceof` would fail.
 *
 * **Example** (Recognising an ensforge error)
 *
 * ```ts import.meta.vitest
 * import { ChainError, EnsforgeError } from "@ensforge/sdk"
 *
 * const timeout = new ChainError.ChainError({ reason: new ChainError.RpcTimeout({}) })
 *
 * EnsforgeError.isEnsforgeError(timeout) // => true
 * EnsforgeError.isEnsforgeError(new Error("boom")) // => false
 * ```
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isEnsforgeError: (u: unknown) => u is EnsforgeError = internal.isEnsforgeError
