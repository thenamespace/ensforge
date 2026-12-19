import { Deployments } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"

import type { Finding } from "./report.ts"

/** The latest published `@thenamespace/addresses`: unpkg redirects the unversioned path to the newest release. */
export const namespaceAddressesUrl = "https://unpkg.com/@thenamespace/addresses/dist/addresses.js"

/**
 * How the Namespace deployment differs from a build of `@thenamespace/addresses`: a profile address it no longer
 * lists, or a chain it lists that the profile has no contracts for.
 */
export const namespaceDrift = (source: string): ReadonlyArray<string> => {
  const listed = source.toLowerCase()
  const { mainnet, testnet } = Deployments.namespaces.namespace

  const addresses: ReadonlyArray<readonly [string, string]> = [
    ...Object.entries({ ...mainnet.hybridResolvers }).map(([name, address]) =>
      [`mainnet hybridResolvers.${name}`, address] as const
    ),
    ...Object.entries({ ...testnet.hybridResolvers }).map(([name, address]) =>
      [`testnet hybridResolvers.${name}`, address] as const
    ),
    ...Object.entries({ ...mainnet.chains, ...testnet.chains }).flatMap(([chainId, contracts]) =>
      Object.entries(contracts).map(([name, address]) => [`chains.${chainId}.${name}`, address] as const)
    )
  ]
  const missing = addresses
    .filter(([, address]) => !listed.includes(address.toLowerCase()))
    .map(([label, address]) => `${label} ${address} is no longer listed`)

  const known = new Set([
    mainnet.ensChainId,
    testnet.ensChainId,
    ...Object.keys({ ...mainnet.chains, ...testnet.chains }).map(Number)
  ])
  const added = Array.from(listed.matchAll(/const \w+id = (\d+);/g), (match) => Number(match[1]))
    .filter((chainId) => !known.has(chainId))
    .map((chainId) => `chain ${chainId} is listed; Namespace names may now live there`)

  return [...missing, ...added]
}

/** The Namespace deployment against the latest `@thenamespace/addresses`. */
export const namespaceFindings: Effect.Effect<ReadonlyArray<Finding>, never, HttpClient.HttpClient> = Effect.gen(
  function*() {
    const client = (yield* HttpClient.HttpClient).pipe(HttpClient.followRedirects(), HttpClient.filterStatusOk)

    return yield* client.get(namespaceAddressesUrl).pipe(
      Effect.flatMap((response) => response.text),
      Effect.map((source) =>
        namespaceDrift(source).map((message): Finding => ({ area: "namespace", kind: "drift", message }))
      ),
      Effect.catch((error) =>
        Effect.succeed<ReadonlyArray<Finding>>([
          { area: "namespace", kind: "unreachable", message: `${namespaceAddressesUrl}: ${error.message}` }
        ])
      )
    )
  }
)
