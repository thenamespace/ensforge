import * as Arr from "effect/Array"
import * as Cache from "effect/Cache"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import { type HttpConfig, send } from "./http.ts"
import * as Wire from "./wire/common.ts"
import * as WireOther from "./wire/other.ts"

/**
 * One capability probe: the chains `/status` reports indexed, or the networks `/namespaces/{namespace}` lists.
 *
 * @internal
 */
export interface Probe {
  readonly chainId: number
  readonly probe: "status" | IndexerModel.Namespace
}

/**
 * What a REST indexer serves, read lazily from its `/status` and `/namespaces/{namespace}` routes and cached on the
 * Effect Clock: chain ids, or `undefined` when the route is missing (a minimal compatible server), which is not
 * checked.
 *
 * @internal
 */
export type Capabilities = Cache.Cache<Probe, ReadonlyArray<number> | undefined, IndexerError.IndexerError>

// `/status` changes as chains are indexed; a namespace's networks rarely change.
const statusTtl = 5 * 60_000
const namespaceTtl = 60 * 60_000

/**
 * The capability cache of one REST indexer: `configOf` gives the HTTP config of a client chain.
 *
 * @internal
 */
export const make = (
  configOf: (chainId: number) => Effect.Effect<HttpConfig, IndexerError.IndexerError>
): Effect.Effect<Capabilities> =>
  Cache.makeWith(
    Effect.fnUntraced(
      function*(key: Probe): Effect.fn.Return<ReadonlyArray<number> | undefined, IndexerError.IndexerError> {
        const config = yield* configOf(key.chainId)
        // A missing route is a server that does not report it.
        const missing = (effect: Effect.Effect<unknown, IndexerError.IndexerError>) =>
          Effect.catchReason(effect, "IndexerError", "IndexerNotFound", () => Effect.undefined)

        if (key.probe === "status") {
          const route = "/status"
          const body = yield* missing(send(config, { route, path: route }))
          if (body === undefined) return undefined

          const { data } = yield* Wire.decode(Wire.envelope(WireOther.StatusData), body, { indexer: config.id, route })

          return Arr.flatMap(
            Object.entries(data.chains),
            ([chainId, chain]) =>
              chain.indexed_block === null || chain.indexed_block === undefined ? [] : [Number(chainId)]
          )
        }

        const route = "/namespaces/{namespace}"
        const body = yield* missing(send(config, { route, path: `/namespaces/${key.probe}` }))
        if (body === undefined) return undefined

        const { data } = yield* Wire.decode(Wire.envelope(WireOther.Namespace), body, { indexer: config.id, route })
        const chainIds = Arr.flatMap(
          data.networks ?? [],
          (network) => network.chain_id === null || network.chain_id === undefined ? [] : [network.chain_id]
        )

        // Basenames live on Base when the indexer does not list the networks.
        return chainIds.length > 0 ? chainIds : key.probe === "basenames" ? [8453] : []
      }
    ),
    {
      capacity: 64,
      // A failed probe is asked again on the next read.
      timeToLive: (exit, key) => Exit.isFailure(exit) ? 0 : key.probe === "status" ? statusTtl : namespaceTtl
    }
  )

/**
 * Checks that the indexer serves `namespace` for a client on `clientChainId`, and answers the chain the namespace's
 * answers are read on.
 *
 * **Details**
 *
 * - ENS must be served on the client's own chain, so an indexer for another network is never used by mistake.
 * - A namespace's home chains are the ones besides the client's (Basenames: Base). They must be indexed.
 * - The probes' own failures (unavailable, rate limited) fail the read, so `IndexerFallback` moves on.
 *
 * @internal
 */
export const serve = Effect.fnUntraced(function*(
  capabilities: Capabilities,
  id: string,
  namespace: IndexerModel.Namespace,
  clientChainId: number
): Effect.fn.Return<number, IndexerError.IndexerError> {
  const unsupported = (detail: string) =>
    new IndexerError.IndexerError({ reason: new IndexerError.IndexerUnsupported({ indexer: id, detail }) })

  // A server without `/namespaces` is taken to serve ENS on the client's chain.
  const declared = (yield* Cache.get(capabilities, { chainId: clientChainId, probe: namespace } satisfies Probe))
    ?? (namespace === "ens" ? [clientChainId] : undefined)
  if (declared === undefined || declared.length === 0) return yield* unsupported(`it does not serve ${namespace}`)
  if (namespace === "ens" && !declared.includes(clientChainId)) {
    return yield* unsupported(
      `it serves ENS on chain ${Arr.join(Arr.map(declared, String), ", ")}, not on the client's chain ${clientChainId}`
    )
  }

  const others = Arr.filter(declared, (chainId) => chainId !== clientChainId)
  const home = namespace === "ens" || !Arr.isArrayNonEmpty(others) ? [clientChainId] as const : others
  const indexed = yield* Cache.get(capabilities, { chainId: clientChainId, probe: "status" } satisfies Probe)
  if (indexed !== undefined && !Arr.every(home, (chainId) => indexed.includes(chainId))) {
    return yield* unsupported(`it does not index ${namespace} yet (chain ${Arr.join(Arr.map(home, String), ", ")})`)
  }

  return home[0]
})
