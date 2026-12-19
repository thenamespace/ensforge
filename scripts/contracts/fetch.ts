import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Layer from "effect/Layer"
import * as Path from "effect/Path"

import { SetupError } from "../errors.ts"
import type { Abi } from "./abi.ts"
import { type Record, repositories, type Repository } from "./sources.ts"

/** The URL of a deployment record at its repository's pinned commit. */
export const recordUrl = (record: Record): string => {
  const [repository, path] = splitRecord(record)
  const { commit, repo } = repositories[repository]
  return `https://raw.githubusercontent.com/${repo}/${commit}/${path}`
}

/** The repository and path of a record. */
export const splitRecord = (record: Record): readonly [Repository, string] => {
  const separator = record.indexOf(":")
  return [record.slice(0, separator) as Repository, record.slice(separator + 1)]
}

/**
 * Reads the upstream files ABIs are generated from: deployment records at their pinned commits and Sourcify's
 * verified contracts. Pinned files never change, so each is fetched once and kept in a cache folder.
 */
export class Upstream extends Context.Service<
  Upstream,
  {
    /** The `abi` of a deployment record. */
    readonly recordAbi: (record: Record) => Effect.Effect<Abi, SetupError>
    /** The ABI of the contract Sourcify verified at `address` on `chainId`. */
    readonly sourcifyAbi: (chainId: number, address: string) => Effect.Effect<Abi, SetupError>
  }
>()("scripts/Upstream") {
  /** Caches fetched files under `cache` (`.data/contracts` in the repository). */
  static readonly layer = (cache: string) =>
    Layer.effect(
      Upstream,
      Effect.gen(function*() {
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const client = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)

        const cached = Effect.fnUntraced(function*(url: string, file: string) {
          const target = path.join(cache, file)
          if (yield* fs.exists(target)) return yield* fs.readFileString(target)

          const body = yield* client.execute(HttpClientRequest.get(url)).pipe(
            Effect.flatMap((response) => response.text),
            Effect.mapError((error) => SetupError.make({ message: `${url}: ${error.message}` }))
          )
          yield* fs.makeDirectory(path.dirname(target), { recursive: true })
          yield* fs.writeFileString(target, body)
          return body
        }, Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) })))

        const parse = (url: string, body: string) =>
          Effect.try({
            try: () => JSON.parse(body) as unknown,
            catch: () => SetupError.make({ message: `${url}: not JSON` })
          })

        const recordAbi = Effect.fnUntraced(function*(record: Record) {
          const [repository, file] = splitRecord(record)
          const url = recordUrl(record)
          const json = yield* parse(
            url,
            yield* cached(url, path.join(repository, repositories[repository].commit, file))
          )
          const abi = (json as { readonly abi?: Abi }).abi
          if (!Array.isArray(abi)) return yield* SetupError.make({ message: `${url}: no abi` })
          return abi
        })

        const sourcifyAbi = Effect.fnUntraced(function*(chainId: number, address: string) {
          const url = `https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=abi`
          const json = yield* parse(url, yield* cached(url, path.join("sourcify", String(chainId), `${address}.json`)))
          const abi = (json as { readonly abi?: Abi }).abi
          if (!Array.isArray(abi)) return yield* SetupError.make({ message: `${url}: no abi` })
          return abi
        })

        return Upstream.of({ recordAbi, sourcifyAbi })
      })
    )
}
