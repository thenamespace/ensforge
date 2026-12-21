import { NodeServices } from "@effect/platform-node"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { Container, Devnet, Docker, Stack } from "devnet/effect"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as Layer from "effect/Layer"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"

import { bignameImage, postgresImage, profileRoot } from "./bigname/image.ts"
import { devnetRoles } from "./bigname/manifests.ts"

/**
 * bigname's name for the chain it indexes: the devnet answers as Ethereum mainnet.
 *
 * @internal
 */
export const indexedChain = "ethereum-mainnet"

/**
 * bigname did not reach a block in time.
 *
 * @internal
 */
export class IndexingTimeout
  extends Schema.TaggedError<IndexingTimeout, { readonly brand: unique symbol }>()("IndexingTimeout", {
    message: Schema.String
  })
{}

// `/v1/status`: each chain by its chain id.
const Status = Schema.Struct({
  data: Schema.Struct({
    chains: Schema.Record(Schema.String, Schema.Struct({ indexed_block: Schema.NullOr(Schema.Number) }))
  })
})

/**
 * bigname running against the `Indexed` devnet's `l1`: Postgres, the schema, a SELECT-only login, the phase runner and
 * the API, started for one test file and removed when its layer closes. Indexers cannot follow `evm_revert`, so the
 * tests on it never revert.
 *
 * @internal
 */
export class Bigname extends Context.Service<
  Bigname,
  {
    /** The API's base URL on this host. */
    readonly url: string
    /** Waits until bigname has published `block`, the chain's latest block by default. */
    readonly waitForIndexed: (block?: bigint) => Effect.Effect<bigint, IndexingTimeout>
  }
>()("@ensforge/sdk/test/services/Bigname") {
  static readonly layer = Layer.effect(
    Bigname,
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Indexed, "l1")
      const image = yield* bignameImage(devnetRoles(l1))
      const rpcUrl = yield* Docker.fromContainers(l1.rpcUrl)

      const postgres = Container.postgres({ image: postgresImage, database: "bigname" })
      const writer = `postgres://postgres:${postgres.password}@postgres:5432/bigname`
      const reader = "postgres://bigname_reader:bigname_reader@postgres:5432/bigname"
      const bigname = (name: string, command: ReadonlyArray<string>, options: Partial<Container.Options<string>>) =>
        Container.make({ name, image, command, pull: "never", ...options })

      const stack = Stack.make("bigname", {
        services: {
          postgres,
          schema: bigname("schema", ["phases-migrate", "--database-url", writer], { readiness: Container.completed }),
          // The phase runner verifies through, and the API reads through, a SELECT-only login, as bigname's own
          // end-to-end harness provisions it.
          reader: Container.make({
            name: "reader",
            image: postgresImage,
            env: { PGPASSWORD: postgres.password },
            command: [
              "psql",
              "--host=postgres",
              "--username=postgres",
              "--dbname=bigname",
              "--set=ON_ERROR_STOP=1",
              "--command",
              `CREATE ROLE bigname_reader LOGIN PASSWORD 'bigname_reader'
                 NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
               GRANT CONNECT ON DATABASE bigname TO bigname_reader;
               GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO bigname_reader;
               GRANT USAGE ON SCHEMA bigname_phase TO bigname_reader;
               GRANT SELECT ON ALL TABLES IN SCHEMA bigname_phase TO bigname_reader;
               GRANT EXECUTE ON FUNCTION bigname_phase.revalidate_resolution_lookup_state_read_only(
                 text, bigint, text, jsonb, jsonb, uuid, text, text) TO bigname_reader;`
            ],
            readiness: Container.completed
          }),
          phases: bigname("phases", [
            "phases",
            "--database-url",
            writer,
            "--verification-database-url",
            reader,
            "--metrics-bind-addr",
            "0.0.0.0:9100",
            "--chain",
            indexedChain,
            "--source",
            `${indexedChain}:devnet:drpc:ethereum_head:0=DEVNET_RPC_URL`,
            "--hydration-rpc",
            `${indexedChain}=${rpcUrl}`,
            "--manifests-root",
            profileRoot
          ], {
            env: {
              DEVNET_RPC_URL: rpcUrl,
              // The devnet runs mainnet's chain id on its own genesis.
              BIGNAME_PHASE_RUNNER_RPC_CHAIN_CHECK: "chain-id-only",
              BIGNAME_PHASE_RUNNER_LIVE_POLL_MS: "250",
              BIGNAME_DATABASE_MAX_CONNECTIONS: "8"
            }
          }),
          api: bigname("api", [
            "api",
            "--database-url",
            reader,
            "--bind-addr",
            "0.0.0.0:3000",
            "--metrics-bind-addr",
            "0.0.0.0:9101",
            "--chain-rpc-url",
            `${indexedChain}=${rpcUrl}`
          ], {
            env: { BIGNAME_API_RPC_CHAIN_CHECK: "chain-id-only", BIGNAME_DATABASE_MAX_CONNECTIONS: "8" },
            ports: { http: 3000 },
            readiness: Container.http("http", { path: "/healthz" }),
            startupTimeout: "2 minutes"
          })
        },
        dependsOn: {
          schema: { postgres: "started" },
          reader: { schema: "completed" },
          phases: { reader: "completed" },
          api: { reader: "completed" }
        }
      })
      const running = yield* Stack.run(stack)
      const url = running.services.api.ports.http.url

      const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
      const indexed = client.get(`${url}/v1/status`).pipe(
        Effect.flatMap((response) => response.json),
        Effect.flatMap(Schema.decodeUnknownEffect(Status)),
        Effect.map((status) => status.data.chains[String(l1.chainId)]?.indexed_block ?? null),
        Effect.orElseSucceed(() => null)
      )
      const waitForIndexed = Effect.fn("Bigname.waitForIndexed")(function*(block?: bigint) {
        const target = block ?? (yield* l1.use((client) => client.getBlockNumber()).pipe(Effect.orDie))

        // bigname publishes no signal when it reaches a block, so its status is the only thing to wait on.
        return yield* indexed.pipe(
          Effect.map((at) => (at === null ? null : BigInt(at))),
          Effect.filterOrFail(
            (at): at is bigint => at !== null && at >= target,
            (at) => IndexingTimeout.make({ message: `bigname indexed ${at ?? "nothing"}, waiting for ${target}` })
          ),
          Effect.retry({ schedule: Schedule.spaced("250 millis"), times: 1200 })
        )
      })

      yield* waitForIndexed()

      return Bigname.of({ url, waitForIndexed })
    })
  ).pipe(Layer.provide([Docker.layer(), FetchHttpClient.layer]), Layer.provide(NodeServices.layer))
}
