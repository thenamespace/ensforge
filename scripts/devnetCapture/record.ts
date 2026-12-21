import { Abis, Deployments } from "@ensforge/contracts"
import * as Dns from "@ensforge/sdk/Dns"
import * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Name from "@ensforge/sdk/Name"
import * as Resolver from "@ensforge/sdk/Resolver"
import * as Effect from "effect/Effect"
import {
  bytesToHex,
  ccipRequest,
  type Chain,
  ContractFunctionExecutionError,
  createPublicClient,
  custom,
  type EIP1193RequestFn,
  encodeFunctionData,
  type Hex,
  http
} from "viem"
import { normalize, packetToBytes } from "viem/ens"

import { SetupError } from "../errors.ts"

/**
 * What one network's resolutions did at a pinned block: every `eth_call` (CCIP-Read callbacks too) and every gateway
 * answer. `packages/sdk/test/devnet/modules/captures.ts` reads it back.
 */
export interface Recording {
  readonly chainId: number
  readonly blockNumber: string
  readonly timestamp: string
  readonly names: ReadonlyArray<string>
  readonly calls: ReadonlyArray<{ readonly to: Hex; readonly data: Hex }>
  readonly answers: ReadonlyArray<{
    readonly urls: ReadonlyArray<string>
    readonly sender: Hex
    readonly data: Hex
    readonly response: Hex
  }>
}

/**
 * Resolves each of `names`' address on `chain` at its finalized block, through viem and the Universal Resolver, reads
 * each with ensforge's `Name.get` and `Resolver.get`, and DNS names with `Dns.getStatus`, and records the calls and
 * the gateway answers, DNSSEC proofs included. A resolution that reverts is recorded like one that succeeds: the
 * failure is what some tests replay. Errors never carry `url`.
 */
export const record = Effect.fnUntraced(function*(options: {
  readonly chain: Chain
  readonly url: string
  readonly names: ReadonlyArray<string>
}) {
  const { chain, url } = options
  const failed = (step: string) => (cause: unknown) =>
    SetupError.make({
      message: `${chain.name}: ${step} failed: ${
        cause instanceof Error && "shortMessage" in cause ? String(cause.shortMessage) : String(cause)
      }`.replaceAll(url, "<rpc>")
    })

  const upstream = http(url)({ chain })
  const block = yield* Effect.tryPromise({
    try: () => createPublicClient({ chain, transport: http(url) }).getBlock({ blockTag: "finalized" }),
    catch: failed("reading the finalized block")
  })

  const calls = new Map<string, { readonly to: Hex; readonly data: Hex }>()
  const answers = new Map<string, Recording["answers"][number]>()
  // viem's `request` is generic over every RPC method; this one only watches `eth_call` on its way through.
  const request = ((args: { readonly method: string; readonly params?: unknown }) => {
    if (args.method === "eth_call") {
      const [call] = args.params as readonly [{ readonly to: Hex; readonly data: Hex }]
      calls.set(`${call.to}:${call.data}`, { to: call.to, data: call.data })
    }

    return upstream.request(args as never)
  }) as EIP1193RequestFn
  const client = createPublicClient({
    chain,
    transport: custom({ request }),
    ccipRead: {
      request: (parameters) =>
        ccipRequest(parameters).then((response) => {
          answers.set(`${parameters.sender}:${parameters.data}`, { ...parameters, response })

          return response
        })
    }
  })

  for (const name of options.names) {
    yield* Effect.tryPromise({
      try: () =>
        client.getEnsAddress({ name: normalize(name), blockNumber: block.number, strict: true }).catch(
          (error: unknown) => {
            if (error instanceof ContractFunctionExecutionError) return null
            throw error
          }
        ),
      catch: failed(`resolving ${name}`)
    })
  }

  // ensforge's own reads touch more than the Universal Resolver: the registry, the NameWrapper, the registrar and the
  // resolver's interfaces. Recording their calls too lets `Captured` serve them; a read that fails is recorded alike.
  const ens = Ensforge.make({ chain, transports: { [chain.id]: custom({ request }) }, publicRpc: false })
  yield* Effect.tryPromise({
    try: () =>
      Promise.allSettled(options.names.flatMap((name) => [
        Name.get(ens, { name, blockNumber: block.number }),
        Resolver.get(ens, { name, blockNumber: block.number })
      ])),
    catch: failed("reading with ensforge")
  })

  // DNS names: the DNSSEC gateway's proof of each `_ens` TXT record, posted as `Dns.getStatus` posts it, and the
  // calls `Dns.getStatus` makes to check it (the registry, the DNS registrar, its suffix list and the oracle).
  const deployment = Deployments.get({ chainId: chain.id })
  const provider = deployment?.v2?.dns?.gatewayProvider
  const dnsNames = options.names.filter((name) => !name.endsWith(".eth"))
  if (deployment?.v2 !== undefined && provider !== undefined && dnsNames.length > 0) {
    const sender = deployment.v2.contracts.universalResolver
    const urls = yield* Effect.tryPromise({
      try: () =>
        client.readContract({ address: provider, abi: Abis.v2.dnssecGatewayProvider, functionName: "gateways" }),
      catch: failed("reading the DNSSEC gateways")
    })
    for (const name of dnsNames) {
      const data = encodeFunctionData({
        abi: Abis.shared.dnssecGateway,
        functionName: "resolve",
        args: [bytesToHex(packetToBytes(`_ens.${name}`)), 16]
      })
      const response = yield* Effect.tryPromise({
        try: () => ccipRequest({ data, sender, urls: [...urls] }),
        catch: failed(`fetching the DNSSEC proof of _ens.${name}`)
      })
      answers.set(`${sender}:${data}`, { urls: [...urls], sender, data, response })
    }
    yield* Effect.tryPromise({
      try: () => Promise.allSettled(dnsNames.map((name) => Dns.getStatus(ens, { name }))),
      catch: failed("reading DNS names with ensforge")
    })
  }

  return {
    chainId: chain.id,
    blockNumber: String(block.number),
    timestamp: String(block.timestamp),
    names: options.names,
    calls: [...calls.values()],
    answers: [...answers.values()]
  } satisfies Recording
})
