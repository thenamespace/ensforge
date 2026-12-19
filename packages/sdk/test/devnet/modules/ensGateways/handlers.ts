import { Abis } from "@ensforge/contracts"
import type { Chain, DevnetError } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import { type Address, decodeFunctionData, encodeAbiParameters, type Hex, isAddressEqual } from "viem"

import type { Entry } from "../../fixtures/Fixture.ts"
import { l2Chains } from "../l2Namespaces.ts"
import { gatewayAnswer, txtProof } from "./dnssec.ts"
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
 *
 * @internal
 */
export interface Sources {
  readonly l1: Chain.Handle
  readonly l2: { readonly [chain in keyof typeof l2Chains]?: L2Chain }
  readonly dnsFixtures: ReadonlyArray<Entry>
  readonly registry: Address
  readonly nameWrapper: Address
  readonly offchainDatabase: Address
}

/**
 * Every route's handler. Answers the families' resolvers verify are signed by `gatewaySigner` and expire an hour
 * after Ethereum's clock; Linea's and the primary names' gateway resolvers take the answer as it is.
 *
 * @internal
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

        return yield* signed(lookup, result, (yield* now) + 3600n)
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

      return yield* signed(lookup, read(database, resolveCall(lookup.data).data), (yield* now) + 3600n)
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
          (result) => Effect.flatMap(now, (at) => signed(lookup, result, at + 3600n))
        )
    ),
    // `<address>.<coin type>.reverse`: the name the chain's L2ReverseRegistrar holds for the address.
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

        return encodeAbiParameters([{ type: "string" }], [primary])
      })),
    // ENSIP-17's gateway: a DNSSEC proof of the TXT records the DNS fixtures publish (their `dnsTxt` facts).
    dns: lookups("dns", (lookup) =>
      Effect.gen(function*() {
        const [wireName] = decodeFunctionData({ abi: Abis.shared.dnssecGateway, data: lookup.data }).args
        const name = dnsDecode(wireName)
        const texts = sources.dnsFixtures.filter((entry) => entry.name === name).map((entry) =>
          String(entry.facts["dnsTxt"])
        )
        if (texts.length === 0) {
          return yield* new GatewayError({ route: "dns", message: `no TXT records for ${name}`, status: 404 })
        }

        return gatewayAnswer(txtProof(name, texts, Number(yield* now) - 3600))
      })),
    // Blockful's gateway: a POST with an EIP-712 signature is a write; anything else is a read.
    offchainDatabase: (request) =>
      request.method === "POST" && Predicate.hasProperty(request.body, "signature")
        ? databaseWrite(request.body)
        : databaseRead(request)
  }
}
