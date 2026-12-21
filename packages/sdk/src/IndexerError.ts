/**
 * Failures in indexer reads: an indexer that cannot serve the query, cannot be reached, is behind, or answers with
 * something ensforge cannot read.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Data from "effect/Data"
import * as Predicate from "effect/Predicate"

import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/errors/ensforgeError.ts"

const TypeId = "~@ensforge/sdk/IndexerError" as const

/**
 * Where an indexer failure happened: the indexer, the route and the HTTP status, as far as they are known.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Origin {
  /** The id of the indexer that failed, such as `"bigname"`. */
  readonly indexer?: string | undefined
  /** The route of the request, such as `"/names/{name}"`. */
  readonly route?: string | undefined
  /** The HTTP status of the answer, when there was one. */
  readonly status?: number | undefined
}

// The indexer, with the route that failed: `bigname (/names/{name})`.
const subject = (origin: Origin): string =>
  `${origin.indexer ?? "The indexer"}${origin.route === undefined ? "" : ` (${origin.route})`}`

const withStatus = (summary: string, origin: Origin): string =>
  origin.status === undefined ? summary : `${summary} (HTTP ${origin.status})`

/**
 * The indexer does not serve the query: the method, the namespace, the client's chain, a snapshot or a finality.
 *
 * **Details**
 *
 * Code `INDEXER_UNSUPPORTED`. Retrying fails the same way. `IndexerFallback` moves on to the next indexer.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerUnsupported extends Data.TaggedError("IndexerUnsupported")<EnsforgeError.ReasonFields & Origin> {
  readonly code = "INDEXER_UNSUPPORTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Use an indexer that serves the query, or combine indexers with `IndexerFallback.make`."
  override get message(): string {
    return internal.withDetail(`${subject(this)} does not serve this query`, this.detail)
  }
}

/**
 * The indexer did not answer: a network failure, a timeout or a server error.
 *
 * **Details**
 *
 * Code `INDEXER_UNAVAILABLE`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerUnavailable extends Data.TaggedError("IndexerUnavailable")<EnsforgeError.ReasonFields & Origin> {
  readonly code = "INDEXER_UNAVAILABLE"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry later, or add a second indexer with `IndexerFallback.make`."
  override get message(): string {
    return internal.withDetail(withStatus(`${subject(this)} did not answer`, this), this.detail)
  }
}

/**
 * The indexer is rate limiting the client.
 *
 * **Details**
 *
 * Code `INDEXER_RATE_LIMITED`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerRateLimited extends Data.TaggedError("IndexerRateLimited")<EnsforgeError.ReasonFields & Origin> {
  readonly code = "INDEXER_RATE_LIMITED"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry later, or pass the indexer's API key in `headers` if it offers one."
  override get message(): string {
    return internal.withDetail(withStatus(`${subject(this)} is rate limiting requests`, this), this.detail)
  }
}

/**
 * The indexer has not caught up with the chain, so it cannot answer at the state the query asks for.
 *
 * **Details**
 *
 * Code `INDEXER_BEHIND`. Retrying can succeed.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerBehind extends Data.TaggedError("IndexerBehind")<EnsforgeError.ReasonFields & Origin> {
  readonly code = "INDEXER_BEHIND"
  readonly isRetryable: boolean = true
  readonly hint: string = "Retry later; the indexer is catching up with the chain."
  override get message(): string {
    return internal.withDetail(withStatus(`${subject(this)} is behind the chain`, this), this.detail)
  }
}

/**
 * The indexer rejected the request, such as an option value it does not accept.
 *
 * **Details**
 *
 * Code `INDEXER_REQUEST_REJECTED`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerRequestRejected
  extends Data.TaggedError("IndexerRequestRejected")<EnsforgeError.ReasonFields & Origin>
{
  readonly code = "INDEXER_REQUEST_REJECTED"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the query's options; the detail says what the indexer rejected."
  override get message(): string {
    return internal.withDetail(withStatus(`${subject(this)} rejected the request`, this), this.detail)
  }
}

/**
 * The indexer's answer is not valid JSON, or does not have the shape of its API.
 *
 * **Details**
 *
 * Code `INDEXER_RESPONSE_INVALID`. Retrying fails the same way.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerResponseInvalid
  extends Data.TaggedError("IndexerResponseInvalid")<EnsforgeError.ReasonFields & Origin>
{
  readonly code = "INDEXER_RESPONSE_INVALID"
  readonly isRetryable: boolean = false
  readonly hint: string = "The indexer or its API version is at fault; report it to the indexer's operator."
  override get message(): string {
    return internal.withDetail(`${subject(this)} answered with a response ensforge cannot read`, this.detail)
  }
}

/**
 * The indexer does not know the name, address or contract the query is about.
 *
 * **Details**
 *
 * Code `INDEXER_NOT_FOUND`. Retrying fails the same way. Reads of one resource answer `null` instead, unless they are
 * `strict`.
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerNotFound extends Data.TaggedError("IndexerNotFound")<
  EnsforgeError.ReasonFields & Origin & { readonly resource?: string | undefined }
> {
  readonly code = "INDEXER_NOT_FOUND"
  readonly isRetryable: boolean = false
  readonly hint: string = "Check the name or address; without `strict`, reads of one resource answer `null`."
  override get message(): string {
    return internal.withDetail(
      this.resource === undefined
        ? `${subject(this)} does not know the resource`
        : `${subject(this)} does not know ${this.resource}`,
      this.detail
    )
  }
}

/**
 * The reason behind an `IndexerError`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Reason =
  | IndexerUnsupported
  | IndexerUnavailable
  | IndexerRateLimited
  | IndexerBehind
  | IndexerRequestRejected
  | IndexerResponseInvalid
  | IndexerNotFound

/**
 * An indexer could not answer a read. Some failures are worth retrying; `isRetryable` says which.
 *
 * **Details**
 *
 * `reason` says which failure it is and carries the indexer's id, the route and the HTTP status when known. Narrow on
 * `reason._tag` (or `code`), or use `Effect.catchReason` in the Effect API. The context fields say where it happened.
 *
 * **Example** (Reading an indexer failure)
 *
 * ```ts import.meta.vitest
 * import { IndexerError } from "@ensforge/sdk"
 *
 * const error = new IndexerError.IndexerError({
 *   reason: new IndexerError.IndexerRateLimited({ indexer: "bigname", status: 429 })
 * })
 *
 * error.shortMessage // => "bigname is rate limiting requests (HTTP 429)"
 * error.isRetryable // => true
 * ```
 *
 * @stability stable
 * @category errors
 * @since 1.3.0
 */
export class IndexerError extends Data.TaggedError("IndexerError")<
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
    return internal.docsPath("IndexerError", this.reason._tag)
  }

  get docsUrl(): string {
    return internal.docsUrl("IndexerError", this.reason._tag)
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
 * Checks whether a value is an `IndexerError`, from any copy of the package.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isIndexerError = (u: unknown): u is IndexerError => Predicate.hasProperty(u, TypeId)
