import * as Result from "effect/Result"

// RPC, gateway and indexer URLs often carry an API key in the path (`/v2/<key>`) or the query (`?apikey=`), and
// errors are logged and sent to error trackers. Errors show URLs only through these functions.

// A path segment with a run this long of URL-safe characters is treated as a credential. A dot ends a run: the parts
// of a token such as a JWT are long, a file name's are not.
const credentialSegment = /(?:^|\.)[\w-]{16,}(?:\.|$)/u

/**
 * Returns the URL without its user info, query, fragment or credential-like path segments.
 *
 * @internal
 */
export const redactUrl = (url: string): string => {
  const result = Result.try(() => new URL(url))
  if (Result.isFailure(result)) return "<invalid URL>"

  const parsed = result.success
  const path = parsed.pathname
    .split("/")
    .map((segment) => (credentialSegment.test(segment) ? "***" : segment))
    .join("/")

  return `${parsed.protocol}//${parsed.host}${path === "/" ? "" : path}`
}

/**
 * Redacts every URL in a text, such as a viem error message that includes the request URL.
 *
 * @internal
 */
export const redactUrls = (text: string): string =>
  text.replace(/\b(?:https?|wss?):\/\/[^\s"'<>)]+/gu, (url) => redactUrl(url))
