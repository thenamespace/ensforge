import { Ensforge } from "@ensforge/sdk"
import * as EffectEnsforge from "@ensforge/sdk/effect/Ensforge"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import type * as Scope from "effect/Scope"
import { readFileSync } from "node:fs"
import { createServer, type IncomingHttpHeaders } from "node:http"
import type { AddressInfo } from "node:net"
import { type Chain, http } from "viem"
import { mainnet } from "viem/chains"

import type * as EnsforgeError from "@ensforge/sdk/EnsforgeError"
import type * as Indexer from "@ensforge/sdk/Indexer"

// A local server speaking bigname's REST API from recorded answers, so the REST adapters are tested over real HTTP.

/**
 * A recorded answer: `packages/sdk/test/fixtures/indexer/<indexer>/<name>.json`.
 */
export const fixture = (indexer: "bigname" | "goldsky", name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/indexer/${indexer}/${name}.json`, import.meta.url), "utf8"))

/** A request the server received. */
export interface Received {
  readonly method: string
  readonly path: string
  readonly query: URLSearchParams
  readonly headers: IncomingHttpHeaders
  readonly body: unknown
}

/** How the server answers a request. */
export interface Answer {
  /** @default 200 */
  readonly status?: number
  /** Sent as JSON. */
  readonly body?: unknown
  /** Sent as is, instead of `body`. */
  readonly text?: string
  readonly headers?: Readonly<Record<string, string>>
  /** Never answer. */
  readonly hang?: boolean
  /** Close the connection without answering. */
  readonly reset?: boolean
}

type Responder = Answer | ((request: Received) => Answer)

/** The server: its URL, what it received, and how it answers each path. */
export interface FakeIndexer {
  readonly url: string
  readonly requests: ReadonlyArray<Received>
  /** Each request, as it arrives. */
  readonly received: Queue.Queue<Received>
  /** Answers every request to `path` (such as `/v1/names/nick.eth`). */
  readonly on: (path: string, responder: Responder) => void
  /** Answers the next request to `path`, before any `on` answer. */
  readonly once: (path: string, responder: Responder) => void
}

/** The not-found answer bigname gives. */
export const notFound: Answer = {
  status: 404,
  body: { error: { code: "not_found", message: "not found", details: {} } }
}

/**
 * Starts the server for the scope. It answers `/status` and `/namespaces/*` with bigname's mainnet answers unless
 * told otherwise, and anything it has no answer for with bigname's `404`.
 */
export const makeFakeIndexer = (
  indexer: "bigname" | "goldsky" = "bigname"
): Effect.Effect<FakeIndexer, never, Scope.Scope> =>
  Effect.gen(function*() {
    const received = yield* Queue.unbounded<Received>()
    const requests: Array<Received> = []
    const persistent = new Map<string, Responder>()
    const pending = new Map<string, Array<Responder>>()
    const version = indexer === "bigname" ? "/v1" : "/v2"
    persistent.set(`${version}/status`, { body: fixture(indexer, "status") })
    persistent.set(`${version}/namespaces/ens`, { body: fixture(indexer, "namespace-ens") })
    persistent.set(`${version}/namespaces/basenames`, { body: fixture(indexer, "namespace-basenames") })

    const server = createServer((incoming, outgoing) => {
      const chunks: Array<Buffer> = []
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk))
      incoming.on("end", () => {
        const url = new URL(incoming.url ?? "/", "http://localhost")
        const text = Buffer.concat(chunks).toString("utf8")
        const request: Received = {
          method: incoming.method ?? "GET",
          path: url.pathname,
          query: url.searchParams,
          headers: incoming.headers,
          body: text === "" ? undefined : JSON.parse(text)
        }
        requests.push(request)
        Queue.offerUnsafe(received, request)

        const responder = pending.get(url.pathname)?.shift() ?? persistent.get(url.pathname) ?? notFound
        const answer = typeof responder === "function" ? responder(request) : responder
        if (answer.hang === true) return
        if (answer.reset === true) return void incoming.socket.destroy()

        outgoing.writeHead(answer.status ?? 200, { "content-type": "application/json", ...answer.headers })
        outgoing.end(answer.text ?? (answer.body === undefined ? "" : JSON.stringify(answer.body)))
      })
    })

    yield* Effect.acquireRelease(
      Effect.callback<void>((resume) => void server.listen(0, "127.0.0.1", () => resume(Effect.void))),
      () =>
        Effect.callback<void>((resume) => {
          server.closeAllConnections()
          server.close(() => resume(Effect.void))
        })
    )
    const { port } = server.address() as AddressInfo

    return {
      url: `http://127.0.0.1:${port}`,
      requests,
      received,
      on: (path, responder) => void persistent.set(path, responder),
      once: (path, responder) => void pending.set(path, [...pending.get(path) ?? [], responder])
    }
  })

/** A mainnet client reading through `indexer`, whose RPC is never reached. */
export const clientWith = (indexer: Indexer.Indexer | undefined, chain: Chain = mainnet): Ensforge.Ensforge =>
  Ensforge.make({
    chain,
    indexer,
    transports: { [chain.id]: http("http://127.0.0.1:9") },
    publicRpc: false
  })

/** Any indexer read of the Effect API, for lists of reads. */
export type Read = Effect.Effect<unknown, EnsforgeError.EnsforgeError, EffectEnsforge.Ensforge>

/** The Effect API's client service, for `clientWith`'s client. */
export const layerWith = (indexer: Indexer.Indexer | undefined, chain: Chain = mainnet) =>
  Layer.succeed(EffectEnsforge.Ensforge, clientWith(indexer, chain))
