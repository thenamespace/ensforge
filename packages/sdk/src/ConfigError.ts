/**
 * Failures in how the ensforge client is set up: the chain, the deployment, the transports and the options.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/ConfigError" as const

/**
 * The chain has no built-in ENS deployment, and the options name none.
 *
 * **Details**
 *
 * Code `UNKNOWN_CHAIN`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class UnknownChain
  extends Data.TaggedError("UnknownChain")<EnsforgeError.ReasonFields & { readonly chainId: number }>
{
  readonly code = "UNKNOWN_CHAIN"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass `deployment` for a chain without a built-in ENS deployment."
  override get message(): string {
    return internal.withDetail(`ensforge has no ENS deployment for chain ${this.chainId}`, this.detail)
  }
}

/**
 * The deployment profile is invalid, or is for another chain than `chain`.
 *
 * **Details**
 *
 * Code `INVALID_DEPLOYMENT`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidDeployment
  extends Data.TaggedError("InvalidDeployment")<EnsforgeError.ReasonFields & { readonly issues: ReadonlyArray<string> }>
{
  readonly code = "INVALID_DEPLOYMENT"
  readonly isRetryable: boolean = false
  readonly hint: string = "Fix the problems listed in `issues`; `Deployments.issues` lists them without throwing."
  override get message(): string {
    return internal.withDetail(`The deployment profile is invalid: ${this.issues.join("; ")}`, this.detail)
  }
}

/**
 * ensforge has no transport for a chain the call needs: none in `transports`, and no public RPC for it.
 *
 * **Details**
 *
 * Code `CHAIN_NOT_CONFIGURED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ChainNotConfigured
  extends Data.TaggedError("ChainNotConfigured")<EnsforgeError.ReasonFields & { readonly chainId: number }>
{
  readonly code = "CHAIN_NOT_CONFIGURED"
  readonly isRetryable: boolean = false
  readonly hint: string =
    "Add a transport for the chain to `transports`. `publicRpc` covers only the ENS chain and the L2 chains ensforge ships a public RPC for."
  override get message(): string {
    return internal.withDetail(`The client cannot reach chain ${this.chainId}`, this.detail)
  }
}

/**
 * A call reached an address with no code: usually a transport on another chain than the deployment.
 *
 * **Details**
 *
 * Code `CONTRACT_NOT_DEPLOYED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ContractNotDeployed extends Data.TaggedError("ContractNotDeployed")<
  EnsforgeError.ReasonFields & { readonly address?: Address | undefined }
> {
  readonly code = "CONTRACT_NOT_DEPLOYED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check that the transport's chain matches the deployment profile."
  override get message(): string {
    return internal.withDetail("No contract is deployed at the called address", this.detail)
  }
}

/**
 * A resolver asked for an off-chain lookup (EIP-3668) while the client has `ccipRead: false`.
 *
 * **Details**
 *
 * Code `CCIP_READ_DISABLED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class CcipReadDisabled extends Data.TaggedError("CcipReadDisabled")<EnsforgeError.ReasonFields> {
  readonly code = "CCIP_READ_DISABLED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Remove `ccipRead: false` from the client's options."
  override get message(): string {
    return internal.withDetail("This name resolves off-chain, and CCIP-Read is disabled", this.detail)
  }
}

/**
 * The deployment, this version of ensforge, or the wallet does not offer a feature the call asked for, such as a
 * paymaster the wallet does not report.
 *
 * **Details**
 *
 * Code `UNSUPPORTED_ON_DEPLOYMENT`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class UnsupportedOnDeployment
  extends Data.TaggedError("UnsupportedOnDeployment")<EnsforgeError.ReasonFields & { readonly feature: string }>
{
  readonly code = "UNSUPPORTED_ON_DEPLOYMENT"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use a deployment or wallet that has the feature, or leave the option out."
  override get message(): string {
    return internal.withDetail(`${this.feature} is not available on this deployment`, this.detail)
  }
}

/**
 * A client or call option has a value ensforge cannot use, such as a viem client without a `chain`, or `paymaster` with
 * `mode: "sequential"`.
 *
 * **Details**
 *
 * Code `INVALID_OPTION`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class InvalidOption extends Data.TaggedError("InvalidOption")<
  EnsforgeError.ReasonFields & { readonly option: string; readonly value?: unknown }
> {
  readonly code = "INVALID_OPTION"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass a value the option accepts; its TSDoc lists them."
  override get message(): string {
    return internal.withDetail(
      `${internal.describeInput(this.value)} is not a valid value for \`${this.option}\``,
      this.detail
    )
  }
}

/**
 * An indexer read was called on a client made without `indexer`.
 *
 * **Details**
 *
 * Code `INDEXER_NOT_CONFIGURED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerNotConfigured extends Data.TaggedError("IndexerNotConfigured")<EnsforgeError.ReasonFields> {
  readonly code = "INDEXER_NOT_CONFIGURED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Pass `indexer` to `Ensforge.make`, such as `IndexerBigname.make()`."
  override get message(): string {
    return internal.withDetail("The client has no indexer", this.detail)
  }
}

/**
 * The reason behind a `ConfigError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | UnknownChain
  | InvalidDeployment
  | ChainNotConfigured
  | ContractNotDeployed
  | CcipReadDisabled
  | UnsupportedOnDeployment
  | InvalidOption
  | IndexerNotConfigured

/**
 * The client's setup cannot serve the call. Fix the options passed to `Ensforge.make`; retrying does not help.
 *
 * **Details**
 *
 * `reason` says which failure it is. Narrow on `reason._tag` (or `code`), or use `Effect.catchReason` in the
 * Effect API. The context fields say where it happened, when known.
 *
 * **Example** (Reading a setup failure)
 *
 * ```ts import.meta.vitest
 * import { ConfigError } from "@ensforge/sdk"
 *
 * const error = new ConfigError.ConfigError({ reason: new ConfigError.UnknownChain({ chainId: 10 }) })
 *
 * error.code // => "UNKNOWN_CHAIN"
 * error.reason.chainId // => 10
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class ConfigError extends Data.TaggedError("ConfigError")<
  { readonly reason: Reason } & EnsforgeError.Context
> implements EnsforgeError.Fields {
  readonly [TypeId]: typeof TypeId = TypeId
  readonly [internal.TypeId]: typeof internal.TypeId = internal.TypeId

  override readonly cause: Reason = this.reason

  get code(): Reason["code"] {
    return this.reason.code
  }

  get hint(): string {
    return this.reason.hint
  }

  get isRetryable(): boolean {
    return this.reason.isRetryable
  }

  get shortMessage(): string {
    return this.reason.message
  }

  get details(): string | undefined {
    return internal.details(this.reason)
  }

  get docsPath(): string {
    return internal.docsPath("ConfigError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("ConfigError", this.reason._tag)
  }

  get metaMessages(): ReadonlyArray<string> {
    return internal.metaMessages(this)
  }

  get version(): string {
    return internal.version
  }

  override get message(): string {
    return internal.render(this)
  }
}

/**
 * Checks whether a value is a `ConfigError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isConfigError = (u: unknown): u is ConfigError => Predicate.hasProperty(u, TypeId)
