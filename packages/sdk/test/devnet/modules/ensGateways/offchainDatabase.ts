import { Abis } from "@ensforge/contracts"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import {
  type Address,
  decodeFunctionData,
  encodeFunctionResult,
  type Hex,
  isAddress,
  isAddressEqual,
  isHex,
  recoverTypedDataAddress
} from "viem"

import { GatewayError } from "./GatewayError.ts"

/**
 * The records the database holds for one node.
 *
 * @internal
 */
export interface Records {
  readonly texts: { readonly [key: string]: string }
  /** By coin type, as decimal strings. */
  readonly addresses: { readonly [coinType: string]: Hex }
  readonly contenthash: Hex
}

/**
 * The ERC-7884 database: records by node. Every write replaces it, so a snapshot is the value itself.
 *
 * @internal
 */
export type Database = { readonly [node: Hex]: Records }

const HexString = Schema.String.pipe(Schema.refine((value): value is Hex => isHex(value)))
const AddressString = Schema.String.pipe(Schema.refine((value): value is Address => isAddress(value)))
const Integer = Schema.Union([Schema.Number, Schema.String])

/**
 * An ERC-7884 write as Blockful's client POSTs it: the call, the resolver that reverted, and the EIP-712 signature
 * over the revert's domain and message. Integers come as decimal strings or numbers.
 *
 * @internal
 */
export const Write = Schema.Struct({
  data: HexString,
  sender: AddressString,
  signature: Schema.Struct({
    signature: HexString,
    domain: Schema.Struct({
      name: Schema.String,
      version: Schema.String,
      chainId: Integer,
      verifyingContract: AddressString
    }),
    message: Schema.Struct({ data: HexString, sender: AddressString, expirationTimestamp: Integer })
  })
})

/**
 * @internal
 */
export type Write = typeof Write.Type

const empty: Records = { texts: {}, addresses: {}, contenthash: "0x" }

const refused = (status: number, message: string) => new GatewayError({ route: "offchainDatabase", message, status })

const apply = (database: Database, data: Hex): Database => {
  const call = decodeFunctionData({ abi: Abis.v1.publicResolver, data })
  const update = (node: Hex, f: (records: Records) => Records): Database => ({
    ...database,
    [node]: f(database[node] ?? empty)
  })

  switch (call.functionName) {
    case "setText": {
      const [node, key, value] = call.args

      return update(node, (records) => ({ ...records, texts: { ...records.texts, [key]: value } }))
    }
    case "setAddr": {
      const [node, coinType, value] = call.args.length === 2
        ? [call.args[0], 60n, call.args[1]] as const
        : call.args

      return update(node, (records) => ({ ...records, addresses: { ...records.addresses, [String(coinType)]: value } }))
    }
    case "setContenthash": {
      const [node, contenthash] = call.args

      return update(node, (records) => ({ ...records, contenthash }))
    }
    case "multicall":
      return Arr.reduce(call.args[0], database, apply)
    default:
      throw refused(404, `no handler for ${call.functionName}`)
  }
}

// The nodes a write changes, to check their owner.
const nodesOf = (data: Hex): ReadonlyArray<Hex> => {
  const call = decodeFunctionData({ abi: Abis.v1.publicResolver, data })
  if (call.functionName === "multicall") return call.args[0].flatMap(nodesOf)

  return [call.args[0] as Hex]
}

/**
 * Applies a signed ERC-7884 write to `database`. Stricter than Blockful's gateway: the signed message must carry the
 * posted call, must not have expired on chain time, must name `resolver` on the ENS chain, and its signer must own
 * every node the call writes.
 *
 * @internal
 */
export const write = Effect.fnUntraced(function*<E>(database: Database, request: Write, chain: {
  readonly chainId: number
  readonly resolver: Address
  readonly now: bigint
  readonly ownerOf: (node: Hex) => Effect.Effect<Address, E>
}) {
  const { domain, message, signature } = request.signature
  const signer = yield* Effect.tryPromise({
    try: () =>
      recoverTypedDataAddress({
        domain: { ...domain, chainId: BigInt(domain.chainId) },
        types: {
          Message: [
            { name: "data", type: "bytes" },
            { name: "sender", type: "address" },
            { name: "expirationTimestamp", type: "uint256" }
          ]
        },
        primaryType: "Message",
        message: { ...message, expirationTimestamp: BigInt(message.expirationTimestamp) },
        signature
      }),
    catch: () => refused(401, "the signature does not recover")
  })

  if (message.data !== request.data) return yield* refused(401, "the signed message is for another call")
  if (BigInt(message.expirationTimestamp) < chain.now) return yield* refused(401, "the signed message expired")
  if (BigInt(domain.chainId) !== BigInt(chain.chainId) || !isAddressEqual(domain.verifyingContract, chain.resolver)) {
    return yield* refused(401, "the signed message is for another resolver")
  }
  for (const node of nodesOf(request.data)) {
    const owner = yield* chain.ownerOf(node)
    if (!isAddressEqual(owner, signer)) return yield* refused(401, `${signer} does not own ${node}`)
  }

  return yield* Effect.try({
    try: () => apply(database, request.data),
    catch: (cause) => cause instanceof GatewayError ? cause : refused(400, "the call is not a record write")
  })
})

/**
 * The answer to resolver call `data` (an ENSIP-10 `resolve`'s inner call) from `database`.
 *
 * @internal
 */
export const read = (database: Database, data: Hex): Hex => {
  const call = decodeFunctionData({ abi: Abis.v1.publicResolver, data })
  const records = (node: Hex) => database[node] ?? empty

  switch (call.functionName) {
    case "text":
      return encodeFunctionResult({
        abi: Abis.shared.textResolver,
        functionName: "text",
        result: records(call.args[0]).texts[call.args[1]] ?? ""
      })
    case "addr": {
      if (call.args.length === 1) {
        const address = records(call.args[0]).addresses["60"]

        return encodeFunctionResult({
          abi: Abis.shared.addrResolver,
          functionName: "addr",
          result: address === undefined || address === "0x" ? "0x0000000000000000000000000000000000000000" : address
        })
      }

      return encodeFunctionResult({
        abi: Abis.shared.addressResolver,
        functionName: "addr",
        result: records(call.args[0]).addresses[String(call.args[1])] ?? "0x"
      })
    }
    case "contenthash":
      return encodeFunctionResult({
        abi: Abis.shared.contenthashResolver,
        functionName: "contenthash",
        result: records(call.args[0]).contenthash
      })
    case "multicall":
      return encodeFunctionResult({
        abi: Abis.v1.publicResolver,
        functionName: "multicall",
        result: call.args[0].map((inner) => read(database, inner))
      })
    default:
      return "0x"
  }
}
