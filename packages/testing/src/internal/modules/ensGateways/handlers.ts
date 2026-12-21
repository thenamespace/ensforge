import * as Abis from "@ensforge/contracts/Abis"
import type { Chain, DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { type Address, decodeFunctionData, encodeAbiParameters, type Hex, isAddressEqual } from "viem"

import type { Entry } from "../../../Fixtures.ts"
import { gatewayAnswer, servedProof } from "../../fixtures/builders/dnssec.ts"
import { l2Chains } from "../../l2Chains.ts"
import { GatewayError } from "./GatewayError.ts"
import { l2Answers, type L2Chain, offchainAnswer } from "./l2Answers.ts"
import { dnsDecode, type Lookup, resolveCall, signed } from "./lookups.ts"
import { read, Write, write } from "./offchainDatabase.ts"
import type { Route } from "./routes.ts"
import { type Handler, lookups, type State } from "./server.ts"

type Answer = (lookup: Lookup) => Effect.Effect<Hex, DevnetError.DevnetError>

/**
 * What the handlers read: Ethereum, the L2 chains on the devnet, the seeded DNS fixtures, and the contracts the
 * ERC-7884 gateway checks writes against.
 */
export interface Sources {
  readonly l1: Chain.Handle
  readonly l2: { readonly [chain in keyof typeof l2Chains]?: L2Chain }
  /** The facts of the fixtures that publish DNS zones. */
  readonly dnsFixtures: ReadonlyArray<Entry["facts"]>
  readonly registry: Address
  readonly nameWrapper: Address
  readonly offchainDatabase: Address
}

/**
 * Every route's handler. Answers the families' resolvers verify are signed by `gatewaySigner` and expire an hour
 * after Ethereum's clock; Linea's gateway resolver takes the answer as it is.
 */
export const routeHandlers = (sources: Sources, state: Ref.Ref<State>): { readonly [route in Route]: Handler } => {
  const { l1 } = sources
  const now = l1.use((client) => client.getBlock()).pipe(Effect.map((block) => block.timestamp))

  const onL2 = (route: Route, chain: L2Chain | undefined, answer: (chain: L2Chain) => Answer, sign = true) =>
    lookups(route, (lookup) =>
      Effect.gen(function*() {
        if (chain === undefined) {
          return yield* new GatewayError({ route, message: "its chain is not on this devnet", status: 404 })
        }
        const result = yield* answer(chain)(lookup)
        if (!sign) return result

        return yield* signed(lookup, result, (yield* now) + BigInt("3600"))
      }))

  const ownerOf = Effect.fnUntraced(function*(node: Hex) {
    const owner = yield* l1.use((client) =>
      client.readContract({
        address: sources.registry,
        abi: Abis.v1.ensRegistry,
        functionName: "owner",
        args: [node]
      })
    )
    if (!isAddressEqual(owner, sources.nameWrapper)) return owner

    return yield* l1.use((client) =>
      client.readContract({
        address: sources.nameWrapper,
        abi: Abis.v1.nameWrapper,
        functionName: "ownerOf",
        args: [BigInt(node)]
      })
    )
  })

  const databaseWrite = Effect.fnUntraced(
    function*(body: unknown) {
      const request = yield* Schema.decodeUnknownEffect(Write)(body).pipe(
        Effect.mapError((cause) =>
          new GatewayError({ route: "offchainDatabase", message: "not an ERC-7884 write", status: 400, cause })
        )
      )
      const { database } = yield* Ref.get(state)
      const updated = yield* write(database, request, {
        chainId: l1.chainId,
        resolver: sources.offchainDatabase,
        now: yield* now,
        ownerOf
      })
      yield* Ref.update(state, (current) => ({ ...current, database: updated }))

      return { status: 200, json: { data: "0x" } }
    },
    Effect.mapError((cause) =>
      cause instanceof GatewayError
        ? cause
        : new GatewayError({ route: "offchainDatabase", message: "the chain read failed", status: 500, cause })
    )
  )
  const databaseRead = lookups("offchainDatabase", (lookup) =>
    Effect.gen(function*() {
      const { database } = yield* Ref.get(state)

      return yield* signed(lookup, read(database, resolveCall(lookup.data).data), (yield* now) + BigInt("3600"))
    }))

  return {
    basenames: onL2("basenames", sources.l2.base, l2Answers.basenames),
    linea: onL2("linea", sources.l2.linea, l2Answers.linea, false),
    celonames: onL2("celonames", sources.l2.celo, l2Answers.celonames),
    durin: onL2("durin", sources.l2.base, l2Answers.durin),
    "namespace.base": onL2("namespace.base", sources.l2.base, l2Answers.namespace),
    "namespace.optimism": onL2("namespace.optimism", sources.l2.optimism, l2Answers.namespace),
    "namespace.offchain": lookups(
      "namespace.offchain",
      (lookup) =>
        Effect.flatMap(
          offchainAnswer(lookup),
          (result) => Effect.flatMap(now, (at) => signed(lookup, result, at + BigInt("3600")))
        )
    ),
    // `<address>.<coin type>.reverse`: the name the chain's L2ReverseRegistrar holds for the address, signed for the
    // resolver to verify.
    l2PrimaryNames: lookups("l2PrimaryNames", (lookup) =>
      Effect.gen(function*() {
        const [address = "", coinType = ""] = resolveCall(lookup.data).name.split(".")
        const chainId = Number.parseInt(coinType, 16) - 0x8000_0000
        const name = Object.entries(l2Chains).find(([, id]) => id === chainId)?.[0] as keyof typeof l2Chains | undefined
        const registrar = name === undefined ? undefined : sources.l2[name]?.l2.reverseRegistrar
        const primary = registrar === undefined || registrar === null
          ? ""
          : yield* sources.l2[name!]!.handle.use((client) =>
            client.readContract({
              address: registrar.address,
              abi: Abis.v1.l2ReverseRegistrar,
              functionName: "nameForAddr",
              args: [`0x${address}`]
            })
          )

        return yield* signed(
          lookup,
          encodeAbiParameters([{ type: "string" }], [primary]),
          (yield* now) + BigInt("3600")
        )
      })),
    // ENSIP-17's gateway: a DNSSEC proof of the TXT records the DNS fixtures publish (`zoneFacts`).
    dns: lookups("dns", (lookup) =>
      Effect.gen(function*() {
        const [wireName] = decodeFunctionData({ abi: Abis.shared.dnssecGateway, data: lookup.data }).args

        return gatewayAnswer(servedProof(sources.dnsFixtures, dnsDecode(wireName), Number(yield* now)))
      })),
    // Blockful's gateway: a POST with an EIP-712 signature is a write; anything else is a read.
    offchainDatabase: (request) =>
      request.method === "POST" && Predicate.hasProperty(request.body, "signature")
        ? databaseWrite(request.body)
        : databaseRead(request)
  }
}
