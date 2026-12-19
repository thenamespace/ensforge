import * as Data from "effect/Data"

/**
 * A gateway route could not answer a request, or a test could not reach the gateways.
 *
 * @internal
 */
export class GatewayError extends Data.TaggedError("GatewayError")<{
  readonly route: string
  readonly message: string
  /** The HTTP status the gateway answers with. */
  readonly status: number
  readonly cause?: unknown
}> {}
