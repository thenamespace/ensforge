import * as Arr from "effect/Array"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Rec from "effect/Record"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"

import * as IndexerError from "../../IndexerError.ts"

/**
 * A query string value. Arrays are joined with commas, unless the request lists the key in `repeat`.
 *
 * @internal
 */
export type QueryValue = string | number | bigint | boolean | ReadonlyArray<string> | undefined

/**
 * What one REST indexer is reached with.
 *
 * @internal
 */
export interface HttpConfig {
  /** The adapter's id, for errors. */
  readonly id: string
  /** The base URL with the version path, such as `https://api.bigname.sh/v1`. */
  readonly baseUrl: string
  readonly headers: Readonly<Record<string, string>>
  readonly fetch: typeof globalThis.fetch
  /** Milliseconds per attempt. */
  readonly timeout: number
  readonly retryCount: number
  /** Answers by URL with their ETags, when the ETag cache is on. */
  readonly etags: Map<string, { readonly etag: string; readonly body: unknown }> | undefined
}

/**
 * One request to a REST indexer.
 *
 * @internal
 */
export interface HttpRequest {
  /** The route, for errors, such as `/names/{name}`. */
  readonly route: string
  /** The path below the base URL, already encoded. */
  readonly path: string
  readonly query?: Readonly<Record<string, QueryValue>> | undefined
  /** Keys whose array values repeat the parameter instead of joining with commas. */
  readonly repeat?: ReadonlyArray<string> | undefined
  /** A JSON body, sent with POST. */
  readonly body?: unknown
  /** What a 404 is about, for `IndexerNotFound`. */
  readonly resource?: string | undefined
}

// bigname's error codes, which every compatible server shares.
const reasonsByCode: Readonly<
  Record<string, (origin: IndexerError.Origin & { readonly detail?: string | undefined }) => IndexerError.Reason>
> = {
  stale: (origin) => new IndexerError.IndexerBehind(origin),
  rate_limited: (origin) => new IndexerError.IndexerRateLimited(origin),
  overloaded: (origin) => new IndexerError.IndexerRateLimited(origin),
  request_timeout: (origin) => new IndexerError.IndexerUnavailable(origin),
  internal_error: (origin) => new IndexerError.IndexerUnavailable(origin),
  unsupported: (origin) => new IndexerError.IndexerUnsupported(origin),
  invalid_input: (origin) => new IndexerError.IndexerRequestRejected(origin),
  conflict: (origin) => new IndexerError.IndexerRequestRejected(origin)
}

const retryableStatuses: ReadonlyArray<number> = [408, 429, 502, 503, 504]

// At most this many answers stay in the ETag cache; the oldest goes first.
const etagCapacity = 500

const ErrorEnvelope = Schema.Struct({
  error: Schema.Struct({ code: Schema.optional(Schema.String), message: Schema.optional(Schema.String) })
})
const decodeErrorEnvelope = Schema.decodeUnknownOption(ErrorEnvelope)
const JsonString = Schema.fromJsonString(Schema.Unknown)
const decodeJson = Schema.decodeUnknownResult(JsonString)
const encodeJson = Schema.encodeResult(JsonString)

/**
 * The URL of a request: the base URL, the path and the query, without empty values.
 *
 * @internal
 */
export const urlOf = (config: HttpConfig, request: HttpRequest): string => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value === undefined) continue
    if (typeof value !== "object") {
      params.set(key, String(value))
      continue
    }

    const values: ReadonlyArray<string> = value
    if (values.length === 0) continue
    if (request.repeat?.includes(key) === true) { for (const item of values) params.append(key, item) }
    else params.set(key, Arr.join(values, ","))
  }
  const search = params.toString()

  return `${config.baseUrl}${request.path}${search === "" ? "" : `?${search}`}`
}

type Attempt =
  | { readonly _tag: "Answer"; readonly body: unknown }
  | {
    readonly _tag: "Failure"
    readonly reason: IndexerError.Reason
    /** Milliseconds to wait before retrying: `undefined` when the failure is not retryable, `-1` to back off. */
    readonly delay: number | undefined
  }

const attempt = (config: HttpConfig, request: HttpRequest, url: string, body: string | undefined) => {
  const origin = { indexer: config.id, route: request.route }
  const cached = body === undefined ? config.etags?.get(url) : undefined
  const unavailable = (detail: string, cause?: unknown): Attempt => ({
    _tag: "Failure",
    reason: new IndexerError.IndexerUnavailable({ ...origin, detail, cause }),
    delay: -1
  })

  // Network failures (DNS, resets, CORS) and timeouts are worth retrying.
  const failed = (cause: unknown) => unavailable("the request failed", cause)

  return Effect.tryPromise({
    try: (signal) =>
      config.fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(cached === undefined ? {} : { "if-none-match": cached.etag }),
          ...config.headers
        },
        ...(body === undefined ? {} : { body }),
        signal
      }).then((response) =>
        // The signal cancels the body too, so it is read here: an interrupted read stops downloading.
        response.status === 304 ? { response, text: "" } : response.text().then((text) => ({ response, text }))
      ),
    catch: failed
  }).pipe(
    Effect.timeoutOrElse({
      duration: config.timeout,
      orElse: () => Effect.fail(unavailable(`no answer within ${config.timeout} ms`))
    }),
    Effect.flatMap(({ response, text }) =>
      Effect.map(Clock.currentTimeMillis, (now): Attempt => {
        if (response.status === 304 && cached !== undefined) return { _tag: "Answer", body: cached.body }

        const parsed = text === "" ? Result.succeed(undefined) : decodeJson(text)
        if (response.ok) {
          if (Result.isFailure(parsed)) {
            return {
              _tag: "Failure",
              reason: new IndexerError.IndexerResponseInvalid({
                ...origin,
                status: response.status,
                detail: "the answer is not JSON",
                cause: parsed.failure
              }),
              delay: undefined
            }
          }

          const etag = response.headers.get("etag")
          if (config.etags !== undefined && etag !== null && body === undefined) {
            if (config.etags.size >= etagCapacity) {
              const oldest = config.etags.keys().next()
              if (oldest.done !== true) config.etags.delete(oldest.value)
            }
            config.etags.set(url, { etag, body: parsed.success })
          }

          return { _tag: "Answer", body: parsed.success }
        }

        const error = Option.getOrUndefined(decodeErrorEnvelope(Result.getOrUndefined(parsed)))?.error
        const failed = { ...origin, status: response.status, detail: error?.message }
        if (response.status === 404 || error?.code === "not_found") {
          return {
            _tag: "Failure",
            reason: new IndexerError.IndexerNotFound({ ...failed, resource: request.resource }),
            delay: undefined
          }
        }

        const byCode = error?.code === undefined
          ? undefined
          : Option.getOrUndefined(Rec.get(reasonsByCode, error.code))
        const reason = byCode?.(failed) ?? (response.status === 429
          ? new IndexerError.IndexerRateLimited(failed)
          : response.status === 408 || response.status >= 500
          ? new IndexerError.IndexerUnavailable(failed)
          : new IndexerError.IndexerRequestRejected(failed))
        // bigname answers `stale` when a publication lands between admitting a read and running it, and asks for the
        // same request again.
        if (!retryableStatuses.includes(response.status) && error?.code !== "stale") {
          return { _tag: "Failure", reason, delay: undefined }
        }

        return { _tag: "Failure", reason, delay: retryAfter(response.headers.get("retry-after"), now) ?? -1 }
      })
    ),
    Effect.catch(Effect.succeed)
  )
}

/**
 * `Retry-After` as milliseconds: seconds or an HTTP date, capped at 30 seconds; `undefined` when absent or unusable.
 *
 * @internal
 */
export const retryAfter = (header: string | null, now: number): number | undefined => {
  if (header === null) return undefined

  const seconds = Number(header)
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now

  return Number.isFinite(delay) && delay >= 0 ? Math.min(delay, 30_000) : undefined
}

/**
 * Sends one request to a REST indexer and returns its JSON body.
 *
 * **Details**
 *
 * - Retries `408`, `429`, `502` to `504`, bigname's `stale`, timeouts and network failures up to `retryCount` times.
 *   It waits for `Retry-After` when the answer has one, and backs off from 250 ms, doubling, otherwise.
 * - A `404`, or bigname's `not_found` code, fails with `IndexerNotFound`.
 * - With the ETag cache, a `304` answers the cached body.
 *
 * @internal
 */
export const send = Effect.fnUntraced(function*(
  config: HttpConfig,
  request: HttpRequest
): Effect.fn.Return<unknown, IndexerError.IndexerError> {
  const url = urlOf(config, request)
  const encoded = request.body === undefined ? Result.succeed(undefined) : encodeJson(request.body)
  if (Result.isFailure(encoded)) {
    return yield* new IndexerError.IndexerError({
      reason: new IndexerError.IndexerRequestRejected({
        indexer: config.id,
        route: request.route,
        detail: "the request body is not JSON",
        cause: encoded.failure
      })
    })
  }

  for (let retry = 0;; retry++) {
    const result = yield* attempt(config, request, url, encoded.success)
    if (result._tag === "Answer") return result.body
    if (result.delay === undefined || retry >= config.retryCount) {
      return yield* new IndexerError.IndexerError({ reason: result.reason })
    }

    yield* Effect.sleep(result.delay >= 0 ? result.delay : 250 * 2 ** retry)
  }
})

/**
 * `null` for a resource the indexer does not know, for reads of one resource: a `404` answer.
 *
 * @internal
 */
export const orNull = <A>(
  effect: Effect.Effect<A, IndexerError.IndexerError>
): Effect.Effect<A | null, IndexerError.IndexerError> =>
  Effect.catchReason(effect, "IndexerError", "IndexerNotFound", () => Effect.succeed(null))
