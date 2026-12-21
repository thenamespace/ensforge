import * as Abis from "@ensforge/contracts/Abis"
import { DevnetError, Module } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpBody from "effect/http/HttpBody"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Ref from "effect/Ref"
import {
  type Abi,
  type Address,
  concat,
  encodeFunctionData,
  namehash,
  pad,
  type PrivateKeyAccount,
  stringToHex,
  toHex
} from "viem"

import * as Accounts from "../../../Accounts.ts"
import { factAddress, type Manifest, type Selection } from "../../../Fixtures.ts"
import { moduleDeployer } from "../../deployer.ts"
import type { Contracts, Families, V1, V2 } from "../../fixtures/Context.ts"
import type { L2 } from "../../fixtures/L2Context.ts"
import { l2Chains } from "../../l2Chains.ts"
import { resolutionTypes, routes } from "../l2Families.ts"
import { routeHandlers, type Sources } from "./handlers.ts"
import type { L2Chain } from "./l2Answers.ts"
import { type Override, type Route, routeUrl } from "./routes.ts"
import { serve, type State } from "./server.ts"

/**
 * The devnet's gateways, on each chain's handle: their base URL, the URL a resolver names for a route, and an
 * override that makes a route misbehave until the test ends (the next revert clears it).
 */
export interface Gateways {
  readonly url: string
  readonly routeUrl: (route: Route) => string
  /** Sets `route`'s override, or clears it with `undefined`. */
  readonly override: (route: Route, override: Override | undefined) => Effect.Effect<void, DevnetError.DevnetError>
  /** How many requests `route` has served, reverted with the chains. */
  readonly requests: (route: Route) => Effect.Effect<number, DevnetError.DevnetError>
}

/**
 * `Gateways` on the Promise handle.
 */
export interface PromiseGateways {
  readonly url: string
  readonly routeUrl: (route: Route) => string
  readonly override: (route: Route, override: Override | undefined) => Promise<void>
  readonly requests: (route: Route) => Promise<number>
}

/**
 * What `ensGateways` adds to its chains' handles.
 */
export interface GatewaysContribution extends Module.Contribution {
  readonly effect: { readonly gateways: Gateways }
  readonly promise: { readonly gateways: PromiseGateways }
}

const failed = (method: string, cause: unknown) =>
  new DevnetError.DevnetError({
    module: "ensGateways",
    method,
    reason: new DevnetError.ModuleFailed({ module: "ensGateways", phase: "Start", cause })
  })

// The handle members, over HTTP, so a worker that attaches drives the gateways of the process that started them.
const contribution = (url: string): Pick<Module.Instance, "chain" | "promise" | "manifest"> => {
  const transportFailed = (method: string) => (cause: { readonly message: string }) =>
    new DevnetError.DevnetError({
      module: "ensGateways",
      method,
      reason: new DevnetError.TransportFailed({ host: "gateways", description: cause.message, cause })
    })
  const gateways: Gateways = {
    url,
    routeUrl: (route) => routeUrl(url, route),
    override: (route, override) =>
      HttpClient.post(`${url}control/override`, { body: HttpBody.jsonUnsafe({ route, override: override ?? null }) })
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.asVoid,
          Effect.provide(FetchHttpClient.layer),
          Effect.mapError(transportFailed("override"))
        ),
    requests: (route) =>
      HttpClient.get(`${url}control/requests`).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((response) => response.json),
        Effect.map((counts) => (counts as { readonly [route in Route]?: number })[route] ?? 0),
        Effect.provide(FetchHttpClient.layer),
        Effect.mapError(transportFailed("requests"))
      )
  }

  return {
    chain: () => ({ gateways }),
    promise: (_chain: string, run: Module.Runner) => ({
      gateways: {
        ...gateways,
        override: (route: Route, override: Override | undefined) => run(gateways.override(route, override)),
        requests: (route: Route) => run(gateways.requests(route))
      }
    }),
    manifest: () => ({ url })
  }
}

const start = Effect.fnUntraced(function*(context: Module.StartContext) {
  const l1 = context.chain("l1")
  // A profile without a module leaves its outputs out: Sepolia and V1Live have no L2 families, V1Live no ENSv2.
  const outputs = <A>(module: string, chain = "l1"): A | undefined => {
    try {
      return context.outputs(module, chain) as A
    } catch {
      return undefined
    }
  }
  const v1 = outputs<V1>("ensV1")!
  const v2 = outputs<V2>("ensV2")
  const mocks = outputs<Contracts["mocks"]>("mocks")!
  const families = outputs<Families>("l2Families")
  const seeded = outputs<{ readonly manifest: Manifest }>("fixtures")?.manifest.fixtures ?? []
  const l2 = Object.fromEntries(
    Object.keys(l2Chains).filter((chain) => context.chains.includes(chain)).map((chain): [string, L2Chain] => [
      chain,
      { handle: context.chain(chain), l2: outputs<L2>("l2Namespaces", chain)! }
    ])
  ) as Sources["l2"]

  const state = yield* Ref.make<State>({ overrides: {}, database: {}, requests: {} })
  const url = yield* serve(
    routeHandlers({
      l1,
      l2,
      dnsFixtures: seeded.flatMap((entry) => entry.facts["dnsRecords"] === undefined ? [] : [entry.facts]),
      registry: v1.registry.address,
      nameWrapper: v1.nameWrapper.address,
      offchainDatabase: mocks.resolvers.offchainDatabase.address
    }, state),
    state
  )
  const at = (route: Route) => routeUrl(url, route)

  const send = (
    account: PrivateKeyAccount | undefined,
    contract: { readonly address: Address; readonly abi: Abi },
    functionName: string,
    args: ReadonlyArray<unknown>
  ) => l1.send({ account, to: contract.address, data: encodeFunctionData({ abi: contract.abi, functionName, args }) })

  if (families !== undefined) {
    const operator = moduleDeployer("l2Families")
    const { basenames, linea, celonames, durin, namespace } = families

    yield* send(operator, basenames, "setUrl", [at("basenames")])
    yield* send(operator, linea, "setUrl", [at("linea")])
    yield* send(operator, celonames, "setOffchainGatewayUrls", [[at("celonames")]])
    yield* send(operator, durin, "setURL", [at("durin")])
    for (const hybrid of [namespace.current, namespace.previous]) {
      yield* send(operator, hybrid, "setResolutionUrls", [resolutionTypes.base, [at("namespace.base")]])
      yield* send(operator, hybrid, "setResolutionUrls", [resolutionTypes.optimism, [at("namespace.optimism")]])
      yield* send(operator, hybrid, "setResolutionUrls", [resolutionTypes.offchain, [at("namespace.offchain")]])
    }
    yield* send(operator, namespace.v2, "updateRoute", [
      routes.base,
      at("namespace.base"),
      Accounts.gatewaySigner.address
    ])
    yield* send(operator, namespace.v2, "updateRoute", [
      routes.optimism,
      at("namespace.optimism"),
      Accounts.gatewaySigner.address
    ])
    yield* send(operator, namespace.v2, "updateRoute", [
      routes.offchain,
      at("namespace.offchain"),
      Accounts.gatewaySigner.address
    ])

    // Durin's L1 resolver names each name's registry; alice owns `durin-names.eth` and seeded its registry on Base.
    const durinNames = outputs<Selection>("l2Fixtures", "base")
    if (durinNames !== undefined) {
      const registry = factAddress((yield* durinNames.byId("namespaces.durin.active")).facts, "registry")
      yield* send(Accounts.alice, { address: durin.address, abi: Abis.durin.l1Resolver }, "setL2Registry", [
        namehash("durin-names.eth"),
        BigInt(l2Chains.base),
        registry
      ])
    }
  }

  yield* send(undefined, mocks.resolvers.gateway, "setUrl", [at("l2PrimaryNames")])
  // The L2 primary names' resolver verifies its answers, as mainnet's verifies its proofs of L2 state.
  yield* send(undefined, mocks.resolvers.gateway, "setSigner", [Accounts.gatewaySigner.address])
  yield* send(moduleDeployer("mocks"), mocks.resolvers.offchainDatabase, "setUrl", [at("offchainDatabase")])

  if (v2 !== undefined) {
    yield* send(
      Accounts.owner,
      { address: v2.dnssecGatewayProvider.address, abi: Abis.v2.dnssecGatewayProvider },
      "setGateways",
      [[at("dns")]]
    )
  }
  // OffchainDNSResolver fixes its gateway at construction, in storage slot 0. Under 32 bytes, a string is stored in
  // the slot itself: the bytes left-aligned, the length times two in the last byte.
  const dnsUrl = at("dns")
  yield* l1.use((client) =>
    client.setStorageAt({
      address: v1.offchainDnsResolver.address,
      index: 0,
      value: concat([pad(stringToHex(dnsUrl), { dir: "right", size: 31 }), toHex(dnsUrl.length * 2, { size: 1 })])
    })
  )
  const stored = yield* l1.use((client) =>
    client.readContract({
      address: v1.offchainDnsResolver.address,
      abi: Abis.v1.offchainDnsResolver,
      functionName: "gatewayURL"
    })
  )
  if (stored !== dnsUrl) return yield* failed("start", `OffchainDNSResolver's gateway reads ${stored}`)

  return {
    ...contribution(url),
    participants: [{
      identifier: "module/l1/ensGateways",
      kind: "module",
      chains: context.chains,
      snapshot: Ref.get(state),
      revert: (token: unknown) => Ref.set(state, token as State)
    }]
  } satisfies Module.Instance
})

/**
 * Serves the gateways ENS resolution reaches on the devnet, on 127.0.0.1, and points the resolvers at them before
 * the baseline: the L2 families' CCIP-Read gateways (answered from the L2 chains' state and signed by
 * `Accounts.gatewaySigner`), L2 primary names, ENSIP-17's DNSSEC gateway (proofs of the DNS fixtures' zones) and an
 * ERC-7884 database that takes signed writes. Tests make a route hang, fail or answer a tampered result with
 * `gateways.override`. Enable it on every chain it reads: Ethereum, and the L2 chains where they exist.
 */
export const ensGateways: <const Chains extends string, const O extends {}>(
  options: O & { readonly chains: ReadonlyArray<Chains> }
) => Module.Module<"ensGateways", GatewaysContribution, Chains, O, never, never> = Module.define<
  GatewaysContribution
>()<"ensGateways", {}, never, never>({
  name: "ensGateways",
  identifier: "ensforge/ensGateways",
  start: (context) =>
    start(context).pipe(
      Effect.mapError((cause) => cause instanceof DevnetError.DevnetError ? cause : failed("start", cause))
    ),
  attach: (_context, _options, entries) => {
    const url = entries["l1"]?.["url"]

    return typeof url === "string"
      ? Effect.succeed(contribution(url))
      : Effect.fail(failed("attach", "the manifest has no gateway URL"))
  }
})
