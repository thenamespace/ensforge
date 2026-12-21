import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Address, decodeFunctionResult, encodeFunctionData, getAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import type * as PrimaryName from "../../PrimaryName.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as Coin from "../coinType/coinType.ts"
import { fromViem } from "../errors/fromViem.ts"
import { invalidName, normalize } from "../name/normalize.ts"
import { partsOf } from "../name/parts.ts"
import { call, readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { resolve, universalResolverOf } from "../rpc/universalResolver.ts"
import { defaultCoinType, ethCoinType, l2RegistrarOf, primaryNameCoinType, reverseName } from "./coin.ts"

// `addr(bytes32)` and `addr(bytes32,uint256)`: the profiles a primary name's forward check reads.
const addrSelectors: ReadonlyArray<string> = ["0x3b3b57de", "0xf1cb7e06"]

// The raw `name` record of an address's reverse name, without the forward check.
const unverified = (reader: Reader.Reader, address: Address, coinType: bigint) => {
  const parts = partsOf(reverseName(address, coinType))

  return resolve(
    reader,
    parts,
    encodeFunctionData({ abi: Abis.shared.nameResolver, functionName: "name", args: [parts.node] })
  ).pipe(Effect.map(({ data }) =>
    // A resolver may answer with anything: an answer that does not decode is no name.
    Result.getOrElse(
      Result.try(() => decodeFunctionResult({ abi: Abis.shared.nameResolver, functionName: "name", data })),
      () => ""
    )
  ))
}

// ENSIP-19 reverse resolution through the Universal Resolver, which checks that the name resolves back.
const reverse = (
  reader: Reader.Reader,
  address: Address,
  coinType: bigint
): Effect.Effect<string, EnsforgeError.EnsforgeError> => {
  const universalResolver = universalResolverOf(reader)
  const context = { ...reader.context, contract: universalResolver, functionName: "reverse" }
  const gateways = reader.gatewayUrls

  return call(reader, {
    to: universalResolver,
    data: gateways === undefined
      ? encodeFunctionData({ abi: Abis.v2.universalResolver, functionName: "reverse", args: [address, coinType] })
      : encodeFunctionData({
        abi: Abis.v2.universalResolver,
        functionName: "reverseWithGateways",
        args: [address, coinType, gateways]
      })
  }).pipe(
    Effect.mapError((failure) => fromViem(failure.cause, context, "resolver")),
    Effect.flatMap((answer) => {
      // No data means no code at the read block, such as a block before the deployment.
      if (answer === undefined || answer === "0x") {
        return Effect.fail(
          new ConfigError.ConfigError({
            reason: new ConfigError.ContractNotDeployed({ address: universalResolver }),
            ...context
          })
        )
      }

      const [name] = decodeFunctionResult({ abi: Abis.v2.universalResolver, functionName: "reverse", data: answer })

      return Effect.succeed(name)
    })
  )
}

// Ethereum proves an L2's primary name through its gateway. When that fails for a chain the client does not reach,
// the error says how to read it on the chain instead.
const onUnreachable = (chainId: number) => (error: EnsforgeError.EnsforgeError): EnsforgeError.EnsforgeError => {
  if (error._tag !== "GatewayError" || error.reason._tag === "OffchainLookupInvalid") return error

  const own = error.reason.detail
  const detail = `${own === undefined ? "" : `${own}; `}Ethereum could not prove chain ${chainId}'s primary name, `
    + `which a transport for chain ${chainId} reads on the chain`
  const { url, cause } = error.reason
  const reason = error.reason._tag === "GatewayRequestFailed"
    ? new GatewayError.GatewayRequestFailed({ url, status: error.reason.status, cause, detail })
    : new GatewayError.GatewayResponseInvalid({ url, cause, detail })

  return new GatewayError.GatewayError({
    reason,
    operation: error.operation,
    ensName: error.ensName,
    chainId: error.chainId,
    contract: error.contract,
    functionName: error.functionName
  })
}

/**
 * The stored primary name, `""` for none, and whether the read checked that it resolves back. An L2's primary name
 * is read on the L2 when the client reaches it: its `L2ReverseRegistrar`, then the default name. A read at a past
 * block number stays on Ethereum, whose block numbers they are.
 */
const lookup = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  address: Address,
  coinType: bigint,
  verify: boolean
): Effect.fn.Return<{ readonly name: string; readonly verified: boolean }, EnsforgeError.EnsforgeError> {
  const chainId = coinType === ethCoinType || coinType === defaultCoinType ? null : Coin.toChainId(coinType)
  const registrar = chainId === null ? undefined : l2RegistrarOf(reader.chainId, chainId)
  const throughEthereum = verify ? reverse(reader, address, coinType) : unverified(reader, address, coinType)
  if (chainId === null || registrar === undefined) return { name: yield* throughEthereum, verified: verify }

  const l2 = Reader.on(reader, chainId)
  if (Result.isFailure(l2)) {
    return { name: yield* Effect.mapError(throughEthereum, onUnreachable(chainId)), verified: verify }
  }
  if (reader.blockNumber !== undefined) return { name: yield* throughEthereum, verified: verify }

  const own = yield* readContract(l2.success, {
    address: registrar,
    abi: Abis.v1.l2ReverseRegistrar,
    functionName: "nameForAddr",
    args: [address]
  })

  return { name: own === "" ? yield* unverified(reader, address, defaultCoinType) : own, verified: false }
})

// Which side of the lookup a failure is on: the reverse name's means no primary name, the primary name's means one
// that does not resolve back. A resolver that reverts without data names neither, and counts as no primary name.
const sideOf = (error: EnsforgeError.EnsforgeError): "unset" | "mismatch" | undefined => {
  if (error._tag !== "ResolverError") return undefined

  const { reason } = error
  switch (reason._tag) {
    case "ResolverNotFound":
    case "ResolverNotDeployed":
      return reason.ensName === undefined || Str.endsWith(".reverse")(reason.ensName) ? "unset" : "mismatch"
    case "ResolverProfileUnsupported":
      return reason.selector !== undefined && addrSelectors.includes(Str.toLowerCase(reason.selector))
        ? "mismatch"
        : "unset"
    case "PrimaryNameMismatch":
      return "mismatch"
    default:
      return undefined
  }
}

// One address's primary name, its failures attributed to `operation`.
const read = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: PrimaryName.get.Parameters,
  operation: string
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  const context = { operation }
  const address = getAddress(
    yield* Effect.fromResult(Coin.encodeAddress(ethCoinType, options.address, undefined, context))
  )
  const coinType = yield* primaryNameCoinType(options.coin, ens.chain.id, context)
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const strict = options.strict === true
  const verify = options.verify !== false
  const unset = (cause?: unknown) =>
    new ResolverError.ResolverError({
      reason: new ResolverError.PrimaryNameNotSet({ address, cause }),
      ...reader.context
    })
  const mismatch = (fields: EnsforgeError.ReasonFields) =>
    new ResolverError.ResolverError({ reason: new ResolverError.PrimaryNameMismatch(fields), ...reader.context })

  const found = yield* lookup(reader, address, coinType, verify).pipe(Effect.catch((error) => {
    const side = sideOf(error)
    if (side === undefined) return Effect.fail(error)
    if (!strict) return Effect.succeed(null)

    return Effect.fail(side === "unset" ? unset(error) : mismatch({ cause: error }))
  }))
  if (found === null) return null
  if (found.name === "") {
    if (!strict) return null

    return yield* unset()
  }

  // Names that are not normalized are unsafe to show, and are never normalized here. Encoded labels (`[af2c…]`) pass
  // normalization but name no label a user could read.
  const { name } = found
  if (Result.getOrUndefined(normalize(name)) !== name || Str.includes("[")(name)) {
    if (!strict) return null

    return yield* invalidName(name, { detail: "the primary name is not normalized" }, reader.context)
  }

  if (verify && !found.verified) {
    const { resolvesBack } = yield* Effect.promise(() => import("./forward.ts"))
    if (!(yield* resolvesBack(reader, name, address, coinType))) {
      if (!strict) return null

      return yield* mismatch({ detail: `${name} does not resolve back to ${address}` })
    }
  }

  return name
})

/** @internal */
export const get = Effect.fn("PrimaryName.get")(function*(
  ens: Ensforge.Ensforge,
  options: PrimaryName.get.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  return yield* read(ens, options, "PrimaryName.get")
})

/** @internal */
export const getMany = Effect.fn("PrimaryName.getMany")(function*(
  ens: Ensforge.Ensforge,
  options: PrimaryName.getMany.Parameters
): Effect.fn.Return<ReadonlyArray<string | null>, EnsforgeError.EnsforgeError> {
  const { addresses, ...rest } = options
  const context = { operation: "PrimaryName.getMany" }

  // Every input is checked before the first request, so a bad address in a long list costs no reads.
  yield* Effect.forEach(
    addresses,
    (address) => Effect.fromResult(Coin.encodeAddress(ethCoinType, address, undefined, context)),
    { discard: true }
  )
  yield* primaryNameCoinType(rest.coin, ens.chain.id, context)

  // The reads run concurrently, as concurrent `get` calls do, so their contract reads join one multicall.
  return yield* Effect.forEach(addresses, (address) => read(ens, { ...rest, address }, "PrimaryName.getMany"), {
    concurrency: "unbounded"
  })
})
