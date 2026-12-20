import { NodeHttpServer } from "@effect/platform-node"
import * as Effect from "effect/Effect"
import * as HttpServerRequest from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as NetAddress from "effect/net/NetAddress"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { createServer } from "node:http"
import { bytesToHex, type Hex, hexToBytes } from "viem"

import { GatewayError } from "./GatewayError.ts"
import { Lookup } from "./lookups.ts"
import type { Database } from "./offchainDatabase.ts"
import { Override, Route } from "./routes.ts"

/**
 * What the gateways hold between requests, snapshotted and reverted with the chains: the overrides tests set, and the
 * ERC-7884 database.
 *
 * @internal
 */
export interface State {
  readonly overrides: { readonly [route in Route]?: Override }
  readonly database: Database
}

/**
 * A request to one route: its method, the path after the route, and the body.
 *
 * @internal
 */
export interface RouteRequest {
  readonly method: string
  readonly path: ReadonlyArray<string>
  readonly body: unknown
}

/**
 * How a route answers: the `data` of an EIP-3668 answer, or a status and a JSON body of its own.
 *
 * @internal
 */
export type RouteAnswer = { readonly data: Hex } | { readonly status: number; readonly json: unknown }

/**
 * A route's handler.
 *
 * @internal
 */
export type Handler = (request: RouteRequest) => Effect.Effect<RouteAnswer, GatewayError>

/**
 * A handler for EIP-3668 lookups: POSTed as `{ sender, data }`, or as `GET /{sender}/{data}.json`.
 *
 * @internal
 */
export const lookups = (route: Route, answer: (lookup: Lookup) => Effect.Effect<Hex, unknown>): Handler => (request) =>
  Effect.gen(function*() {
    const [sender, data] = request.path
    const body = request.method === "GET" ? { sender, data: data?.replace(/\.json$/u, "") } : request.body
    const lookup = yield* Schema.decodeUnknownEffect(Lookup)(body).pipe(
      Effect.mapError((cause) => new GatewayError({ route, message: "not an EIP-3668 request", status: 400, cause }))
    )
    const found = yield* answer(lookup).pipe(
      Effect.mapError((cause) =>
        cause instanceof GatewayError
          ? cause
          : new GatewayError({ route, message: "the answer failed", status: 500, cause })
      )
    )

    return { data: found }
  })

const SetOverride = Schema.Struct({ route: Route, override: Schema.NullOr(Override) })

const json = (status: number, body: unknown) => HttpServerResponse.jsonUnsafe(body, { status })

// The last non-zero byte flipped. ABI padding trails most answers, and nothing reads it: flipping a padding byte would
// leave a signed answer valid.
const tamper = (data: Hex): Hex => {
  const bytes = hexToBytes(data)
  let last = bytes.length - 1
  while (last >= 0 && bytes[last] === 0) last--
  if (last === -1) return "0x01"

  bytes[last] = bytes[last]! ^ 0xff

  return bytesToHex(bytes)
}

/**
 * Serves `handlers` on 127.0.0.1 for the enclosing scope, under `/<route>`, and `POST /control/override`, which sets or
 * clears (`override: null`) a route's override. Returns the base URL, ending in `/`.
 *
 * @internal
 */
export const serve = Effect.fnUntraced(function*(
  handlers: { readonly [route in Route]: Handler },
  state: Ref.Ref<State>
) {
  // A hanging route never answers, so shutdown interrupts its requests at once instead of waiting for them.
  const server = yield* NodeHttpServer.make(() => createServer(), {
    port: 0,
    host: "127.0.0.1",
    disablePreemptiveShutdown: true
  }).pipe(Effect.orDie)

  const app = Effect.gen(function*() {
    const request = yield* HttpServerRequest.HttpServerRequest
    const [first = "", ...path] = new URL(request.url, "http://gateway").pathname.slice(1).split("/")
    const body = request.method === "POST" ? yield* Effect.orElseSucceed(request.json, () => undefined) : undefined

    if (first === "control") {
      const set = yield* Schema.decodeUnknownEffect(SetOverride)(body).pipe(Effect.option)
      if (set._tag === "None") return json(400, { message: "expected { route, override }" })

      const { route, override } = set.value
      yield* Ref.update(state, (current) => ({
        ...current,
        overrides: { ...current.overrides, [route]: override ?? undefined }
      }))

      return json(200, {})
    }

    const route = Schema.is(Route)(first) ? first : undefined
    if (route === undefined) return json(404, { message: `no route ${first}` })

    const override = (yield* Ref.get(state)).overrides[route]
    if (override === "hang") return yield* Effect.interruptible(Effect.never)
    if (override === "fail") return json(500, { message: `${route} fails (override)` })

    return yield* handlers[route]({ method: request.method, path, body }).pipe(
      Effect.map((answer) =>
        "data" in answer
          ? json(200, { data: override === "tamper" ? tamper(answer.data) : answer.data })
          : json(answer.status, answer.json)
      ),
      Effect.catchTag("GatewayError", (error) => Effect.succeed(json(error.status, { message: error.message })))
    )
  })

  yield* server.serve(app)

  return `${NetAddress.formatUrlUnsafe(server.address)}/`
})
