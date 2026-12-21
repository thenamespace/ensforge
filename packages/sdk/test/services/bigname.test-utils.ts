import { IndexerBigname, Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { DevnetClient } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { http } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { Bigname } from "./Bigname.ts"

/**
 * An ensforge client on the `Indexed` devnet's `l1` that reads the lane's bigname and never falls back to a public
 * RPC.
 *
 * @internal
 */
export const indexedClient = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Indexed, "l1")
  const bigname = yield* Bigname

  return {
    l1,
    layer: Ensforge.layer({
      chain: l1.chain,
      transports: { [l1.chainId]: http(l1.rpcUrl) },
      deployment: DevnetClient.deployment(l1),
      indexer: IndexerBigname.make({ url: bigname.url }),
      publicRpc: false
    })
  }
})

/**
 * `indexedClient` signing as `account`, with a plan storage of its own. With `rejectAfter`, it signs through a devnet
 * wallet that sends one call per transaction and rejects every send after that many.
 *
 * @internal
 */
export const indexedSigner = Effect.fnUntraced(function*(
  account: PrivateKeyAccount,
  options?: { readonly rejectAfter?: number | undefined }
) {
  const l1 = yield* Devnet.chain(Indexed, "l1")
  const bigname = yield* Bigname

  return {
    l1,
    bigname,
    layer: Ensforge.layer({
      chain: l1.chain,
      transports: { [l1.chainId]: http(l1.rpcUrl) },
      deployment: DevnetClient.deployment(l1),
      indexer: IndexerBigname.make({ url: bigname.url }),
      ...(options?.rejectAfter === undefined
        ? { account }
        : { wallet: l1.wallet(account, { atomic: false, rejectAfter: options.rejectAfter }).client }),
      storage: Plan.memoryStorage(),
      publicRpc: false
    })
  }
})

const Pointer = Schema.NullOr(Schema.Struct({ address: Schema.String }))

/**
 * The fields of bigname's `/v1/names/{name}` answer the smoke test reads over HTTP. Timestamps are decimal strings.
 *
 * @internal
 */
export const IndexedName = Schema.Struct({
  data: Schema.Struct({
    status: Schema.optional(Schema.NullOr(Schema.String)),
    authority: Schema.optional(Schema.NullOr(Schema.String)),
    owner: Schema.optional(Schema.NullOr(Schema.String)),
    manager: Schema.optional(Schema.NullOr(Schema.String)),
    expires_at: Schema.optional(Schema.NullOr(Schema.String)),
    resolver: Schema.optional(Pointer),
    ens_v1: Schema.optional(Schema.Struct({
      expires_at: Schema.optional(Schema.NullOr(Schema.String)),
      resolver: Schema.optional(Pointer)
    }))
  }),
  meta: Schema.Struct({
    as_of: Schema.Record(Schema.String, Schema.Struct({ block_number: Schema.Number }))
  })
})

/**
 * Reads `path` from bigname and decodes it with `schema`; `Option.none()` when bigname answers 404.
 *
 * @internal
 */
export const read = Effect.fnUntraced(function*<S extends Schema.Top>(path: string, schema: S) {
  const bigname = yield* Bigname
  const client = yield* HttpClient.HttpClient

  const response = yield* client.get(`${bigname.url}${path}`)
  if (response.status === 404) return Option.none<S["Type"]>()

  const body = yield* HttpClientResponse.filterStatusOk(response).pipe(Effect.flatMap((ok) => ok.json))

  return Option.some(yield* Schema.decodeUnknownEffect(schema)(body))
})
