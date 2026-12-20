import { Abis } from "@ensforge/contracts"
import type { Chain, DevnetError } from "devnet/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import {
  type Address,
  decodeAbiParameters,
  decodeFunctionData,
  decodeFunctionResult,
  encodeFunctionResult,
  type Hex,
  namehash,
  slice,
  zeroAddress
} from "viem"

import type { L2 } from "../../fixtures/L2Context.ts"
import { GatewayError } from "./GatewayError.ts"
import { type Lookup, resolveCall } from "./lookups.ts"

/**
 * An L2 chain the gateways answer from, with its ENS contracts.
 *
 * @internal
 */
export interface L2Chain {
  readonly handle: Chain.Handle
  readonly l2: L2
}

type Answer = (lookup: Lookup) => Effect.Effect<Hex, DevnetError.DevnetError>

/** `data` called on `resolver`; empty when the call reverts or there is no resolver. */
const callResolver = (chain: L2Chain, resolver: Address, data: Hex): Effect.Effect<Hex, DevnetError.DevnetError> =>
  resolver === zeroAddress
    ? Effect.succeed("0x")
    : chain.handle.use((client) =>
      client.call({ to: resolver, data }).then(({ data }) => data ?? "0x", () => "0x" as const)
    )

/** Basenames and Linea Names: the resolver the ENS-style registry records for the name. */
const registryAnswer = (chain: L2Chain, registry: Address): Answer => (lookup) =>
  Effect.gen(function*() {
    const { name, data } = resolveCall(lookup.data)
    const resolver = yield* chain.handle.use((client) =>
      client.readContract({
        address: registry,
        abi: Abis.v1.ensRegistry,
        functionName: "resolver",
        args: [namehash(name)]
      })
    )

    return yield* callResolver(chain, resolver, data)
  })

/**
 * Each family gateway's answer, from L2 state, as the family's own gateway reads it: the resolver of the name's
 * ENS-style registry (Basenames, Linea), the registry's own `resolve` (Celonames), the registry the L1 resolver named
 * (Durin, whose registry is the resolver), or Namespace's shared resolver on the chain.
 *
 * @internal
 */
export const l2Answers = {
  basenames: (chain: L2Chain): Answer => registryAnswer(chain, chain.l2.basenames!.registry.address),
  linea: (chain: L2Chain): Answer => registryAnswer(chain, chain.l2.linea!.registry.address),
  // The registry is an ENSIP-10 resolver: its `resolve` wraps the answer in `bytes`, which the gateway unwraps.
  celonames: (chain: L2Chain): Answer => (lookup) =>
    chain.handle.use((client) =>
      client.call({ to: chain.l2.celonames!.registry.address, data: lookup.data }).then(({ data }) =>
        decodeFunctionResult({ abi: Abis.shared.extendedResolver, functionName: "resolve", data: data ?? "0x" })
      )
    ),
  // Durin's L1Resolver asks `stuffedResolveCall(name, data, targetChainId, targetRegistryAddress)`.
  durin: (chain: L2Chain): Answer => (lookup) => {
    const [, data, , registry] = decodeAbiParameters(
      [{ type: "bytes" }, { type: "bytes" }, { type: "uint64" }, { type: "address" }],
      slice(lookup.data, 4)
    )

    return callResolver(chain, registry, data)
  },
  namespace: (chain: L2Chain): Answer => (lookup) =>
    callResolver(chain, chain.l2.namespace!.publicResolver.address, resolveCall(lookup.data).data)
} as const

/**
 * The address every name in Namespace's off-chain database resolves to.
 *
 * @internal
 */
export const offchainAddress: Address = "0x0000000000000000000000000000000000C0FFEE"

/** One resolver call answered from Namespace's off-chain database: every name is `offchainAddress`. */
const offchainRecord = (data: Hex): Hex => {
  const call = decodeFunctionData({ abi: Abis.v1.publicResolver, data })
  switch (call.functionName) {
    case "multicall":
      return encodeFunctionResult({
        abi: Abis.v1.publicResolver,
        functionName: "multicall",
        result: Arr.map(call.args[0], offchainRecord)
      })
    case "addr":
      return call.args.length === 1
        ? encodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", result: offchainAddress })
        : encodeFunctionResult({
          abi: Abis.shared.addressResolver,
          functionName: "addr",
          result: call.args[1] === 60n ? offchainAddress : "0x"
        })
    case "text":
      return encodeFunctionResult({
        abi: Abis.shared.textResolver,
        functionName: "text",
        result: call.args[1] === "url" ? "https://ensforge.com/offchain" : ""
      })
    default:
      return "0x"
  }
}

/**
 * The text record Namespace's off-chain database cannot serve: its lookup fails with HTTP 503, as a gateway's does
 * when one backend is down, so a batched read loses that key only.
 *
 * @internal
 */
export const unavailableKey = "unavailable"

/**
 * Namespace's off-chain database (resolution type 9999, route 1): every name is `offchainAddress`, and the text record
 * `unavailableKey` fails.
 *
 * @internal
 */
export const offchainAnswer = (lookup: Lookup): Effect.Effect<Hex, GatewayError> => {
  const { data } = resolveCall(lookup.data)
  const call = decodeFunctionData({ abi: Abis.v1.publicResolver, data })
  if (call.functionName === "text" && call.args[1] === unavailableKey) {
    return Effect.fail(
      new GatewayError({ route: "namespace.offchain", message: `${unavailableKey} is unavailable`, status: 503 })
    )
  }

  return Effect.sync(() => offchainRecord(data))
}
