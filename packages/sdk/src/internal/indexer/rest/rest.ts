import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import type * as Indexer from "../../../Indexer.ts"
import * as IndexerError from "../../../IndexerError.ts"
import type * as IndexerModel from "../../../IndexerModel.ts"
import * as Capabilities from "../capabilities.ts"
import { type HttpConfig, type HttpRequest, send } from "../http.ts"
import * as internal from "../indexer.ts"
import * as Map from "../map/common.ts"
import * as Wire from "../wire/common.ts"
import * as names from "./names.ts"
import * as other from "./other.ts"

/**
 * Connection options every REST indexer takes.
 *
 * @internal
 */
export interface ConnectionOptions {
  readonly url?: string | undefined
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly fetch?: typeof globalThis.fetch | undefined
  readonly timeout?: number | undefined
  readonly retryCount?: number | undefined
  readonly cache?: boolean | undefined
}

/**
 * A server speaking bigname's REST API: bigname itself, Goldsky, a proxy.
 *
 * @internal
 */
export interface RestOptions extends ConnectionOptions {
  readonly id: string
  /** The version path, such as `/v1`. */
  readonly version: string
  /** The public hosts by client chain, used without `url`. */
  readonly hosts: Readonly<Record<number, string>>
  /** What the server serves beyond the shared routes. */
  readonly features: {
    /** `at` (snapshot tokens and times). */
    readonly snapshots: boolean
    /** `safe` and `finalized` reads. */
    readonly finality: boolean
    /** `GET /resolvers?role_holder=`. */
    readonly resolversByRoleHolder: boolean
  }
}

/**
 * What the route groups read with.
 *
 * @internal
 */
export interface Rest {
  readonly id: string
  readonly features: RestOptions["features"]
  /** Fails with `IndexerUnsupported` when the server cannot read at `at` or `finality`. */
  readonly checkSnapshot: (query: Indexer.Query.Snapshot) => Effect.Effect<void, IndexerError.IndexerError>
  /**
   * The HTTP config of the client's chain and the chain a namespace's answers are read on, after checking that the
   * indexer serves ENS on the client's chain and the namespace.
   */
  readonly prepare: (
    context: Indexer.Indexer.Context,
    namespace: IndexerModel.Namespace | undefined
  ) => Effect.Effect<{ readonly config: HttpConfig; readonly chainId: number }, IndexerError.IndexerError>
  /** The HTTP config of the client's chain, without checks. */
  readonly configOf: (chainId: number) => Effect.Effect<HttpConfig, IndexerError.IndexerError>
  /** Sends a request and decodes its answer. */
  readonly get: <S extends Schema.Constraint & { readonly DecodingServices: never }>(
    config: HttpConfig,
    schema: S,
    request: HttpRequest
  ) => Effect.Effect<S["Type"], IndexerError.IndexerError>
  /** Sends a list request and maps its rows to a page. */
  readonly list: <S extends Schema.Constraint & { readonly DecodingServices: never }, A>(
    config: HttpConfig,
    row: S,
    request: HttpRequest,
    toItem: (row: S["Type"]) => A,
    chainId: number
  ) => Effect.Effect<IndexerModel.Page<A>, IndexerError.IndexerError>
}

/**
 * An indexer for a server speaking bigname's REST API.
 *
 * @internal
 */
export const make = (options: RestOptions): Indexer.Indexer => {
  const { id, features } = options
  // The ETag cache and the capability cache belong to this indexer value, and are shared by every client using it.
  const etags: HttpConfig["etags"] = options.cache === true ? new globalThis.Map() : undefined
  let capabilities: Capabilities.Capabilities | undefined

  const unsupported = (detail: string) =>
    Effect.fail(new IndexerError.IndexerError({ reason: new IndexerError.IndexerUnsupported({ indexer: id, detail }) }))

  const configOf = (chainId: number): Effect.Effect<HttpConfig, IndexerError.IndexerError> => {
    const url = options.url ?? options.hosts[chainId]
    if (url === undefined) return unsupported(`it has no public host for chain ${chainId}; pass \`url\``)

    // A URL that already ends with a version path is used as is.
    const trimmed = url.replace(/\/+$/u, "")

    return Effect.succeed({
      id,
      baseUrl: /\/v\d+$/u.test(trimmed) ? trimmed : `${trimmed}${options.version}`,
      headers: options.headers ?? {},
      fetch: options.fetch ?? globalThis.fetch.bind(globalThis),
      timeout: options.timeout ?? 15_000,
      retryCount: options.retryCount ?? 2,
      etags
    })
  }

  // Made on first use, inside an Effect, so its TTLs run on the reading fiber's Clock.
  const capabilitiesOf = Effect.suspend(() =>
    capabilities === undefined
      ? Effect.map(Capabilities.make(configOf), (made) => capabilities ??= made)
      : Effect.succeed(capabilities)
  )

  const get: Rest["get"] = (config, schema, request) =>
    Effect.flatMap(send(config, request), (body) => Wire.decode(schema, body, { indexer: id, route: request.route }))

  const rest: Rest = {
    id,
    features,
    configOf,
    get,
    list: (config, row, request, toItem, chainId) =>
      Effect.map(
        get(config, Wire.envelope(Schema.Array(row)), request),
        (envelope) => Map.page(envelope, Arr.map(envelope.data, toItem), chainId, id)
      ),
    checkSnapshot: (query) => {
      if (query.at !== undefined && !features.snapshots) return unsupported("it cannot read at a snapshot (`at`)")
      if (query.finality !== undefined && query.finality !== "latest" && !features.finality) {
        return unsupported(`it reads only the latest state, not \`finality: "${query.finality}"\``)
      }

      return Effect.void
    },
    prepare: Effect.fnUntraced(function*(context, namespace) {
      const config = yield* configOf(context.chainId)
      const probes = yield* capabilitiesOf
      const ensChain = yield* Capabilities.serve(probes, id, "ens", context.chainId)
      const chainId = namespace === undefined || namespace === "ens"
        ? ensChain
        : yield* Capabilities.serve(probes, id, namespace, context.chainId)

      return { config, chainId }
    })
  }

  // The built-in hosts are the same for every client; a custom URL is another indexer.
  return internal.make({
    id,
    key: `${id}:${options.url ?? "default"}`,
    methods: { ...names.methods(rest), ...other.methods(rest) }
  })
}
