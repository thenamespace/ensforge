import { Abis } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { http, HttpResponse, passthrough } from "msw"
import { setupServer } from "msw/node"
import { getAbiItem, toFunctionSelector } from "viem"

import { type Recording, recordings } from "../devnet/modules/captures.ts"

// A DNSSEC gateway (ENSIP-17 `resolve(name, qtype)`) answers by name and type alone. The Universal Resolver's batch
// gateway asks it as the DNS resolver, not as itself, while the recordings ask it as the Universal Resolver.
const dnssecQuery = toFunctionSelector(getAbiItem({ abi: Abis.shared.dnssecGateway, name: "resolve" }))

// The recorded gateway answers, served where the resolvers send each lookup: `GET` for a URL with `{data}`, a JSON
// `POST` of `{ data, sender }` otherwise, as EIP-3668 clients send them. The devnet's own RPC passes through.
const replay = (recording: Recording) =>
  recording.answers.flatMap(({ data, response, sender, urls }) =>
    urls.map((url) =>
      url.includes("{data}")
        ? http.get(
          url.replace("{sender}", sender.toLowerCase()).replace("{data}", data),
          () => HttpResponse.json({ data: response })
        )
        // oxlint-disable-next-line effecttsgo/async-function
        : http.post(url, async ({ request }) => {
          const body = (await request.clone().json()) as { readonly data?: string; readonly sender?: string }

          return body.data === data
              && (data.startsWith(dnssecQuery) || body.sender?.toLowerCase() === sender.toLowerCase())
            ? HttpResponse.json({ data: response })
            : undefined
        })
    )
  )

const gateways = setupServer(
  http.all(/^http:\/\/127\.0\.0\.1[:/]/u, () => passthrough()),
  ...replay(recordings.mainnet),
  ...replay(recordings.sepolia),
  // A handler that matches a URL but not the body returns nothing, and MSW then sends the request to the network
  // without counting it as unhandled. This last handler answers every such request, so it fails instead. Not 404,
  // which reads as "no records".
  // oxlint-disable-next-line effecttsgo/async-function
  http.all("*", async ({ request }) =>
    HttpResponse.json(
      { error: `no recorded answer for ${request.method} ${request.url} ${await request.text()}` },
      { status: 501 }
    ))
)

/**
 * Serves the `Captured` devnet's recorded gateway answers while the layer lives. A request nothing recorded fails
 * instead of reaching the network.
 *
 * @internal
 */
export const recordedGateways = Layer.effectDiscard(
  Effect.acquireRelease(
    Effect.sync(() => gateways.listen({ onUnhandledFrame: "error" })),
    () => Effect.sync(() => gateways.close())
  )
)
