import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData, isAddressEqual } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as PrimaryName from "../../PrimaryName.ts"
import * as ResolverError from "../../ResolverError.ts"
import { sameAddress } from "../address.ts"
import * as Coin from "../coinType/coinType.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { hasCode } from "./calls.ts"
import { l2RegistrarOf, primaryNameCoinType } from "./coin.ts"
import { resolvesBack } from "./forward.ts"

/**
 * The `L2ReverseRegistrar` of `chainId`, where its primary names are set, or `UnsupportedOnDeployment`.
 *
 * @internal
 */
export const l2Registrar = (
  reader: Reader.Reader,
  chainId: number
): Effect.Effect<Address, ConfigError.ConfigError> => {
  const registrar = l2RegistrarOf(reader.ens.chain.id, chainId)
  if (registrar !== undefined) return Effect.succeed(registrar)

  const elsewhere = (Deployments.l2ReverseRegistrars as Readonly<Record<number, Address | undefined>>)[chainId]
  const detail = elsewhere === undefined
    ? "ENS has an L2 reverse registrar on Base, OP Mainnet, Arbitrum One, Linea, Scroll and their Sepolia testnets"
    : `chain ${chainId}'s registrar is read through ${reader.ens.chain.id === 1 ? "Sepolia" : "Ethereum mainnet"}`

  return Effect.fail(
    new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: `Primary names on chain ${chainId}`, detail }),
      ...reader.context
    })
  )
}

/**
 * Fails with `PrimaryNameMismatch` unless `name` resolves back to `address` on every chain of `chainIds`: its address
 * for the chain, or the default EVM address its resolver falls back to.
 *
 * @internal
 */
export const requireResolvesBack = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  name: string,
  address: Address,
  chainIds: ReadonlyArray<number>
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const missing: Array<number> = []
  for (const chainId of chainIds) {
    const coinType = yield* Effect.fromResult(Coin.fromChainId(chainId, reader.context))
    if (!(yield* resolvesBack(reader, name, address, coinType))) missing.push(chainId)
  }
  if (missing.length === 0) return

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.PrimaryNameMismatch({
      detail: `${name} does not resolve to ${address} on chain ${missing.join(", ")}; set its address for the chain `
        + "or its default EVM address first, or pass `verify: false`"
    }),
    ...reader.context
  })
})

const onePlan = (chainId: number, account: Address | undefined, target: Address, name: string, call: Plan.Call) =>
  makePlan({
    operation: "PrimaryName.set",
    chainId,
    account,
    steps: [{ id: "write", description: name === "" ? "Clear primary name" : "Set primary name", calls: [call] }],
    touches: { names: [], addresses: [target] }
  })

/**
 * The primary name of the signer, or of a contract it owns (Ownable), on an L2: one call to that chain's reverse
 * registrar, sent there by the signer. The ownership is checked here, before the wallet is asked to switch chains.
 *
 * @internal
 */
export const l2Plan = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  options: {
    readonly signer: Address
    readonly target: Address
    readonly chainId: number
    readonly name: string
    readonly verify: boolean
  }
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { signer, target, chainId, name } = options
  const registrar = yield* l2Registrar(reader, chainId)
  const l2 = yield* Effect.fromResult(Reader.on(reader, chainId))
  if (!isAddressEqual(target, signer)) {
    const owner = (yield* hasCode(l2, target))
      ? yield* readContractOrUndefined(l2, { address: target, abi: Abis.shared.ownable, functionName: "owner" })
      : undefined
    if (!sameAddress(owner, signer)) {
      return yield* new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.NotApproved({
          detail: `${signer} cannot set the primary name of ${target} on chain ${chainId}: only the address itself, or `
            + "the Ownable owner of a contract, may"
        }),
        ...l2.context,
        account: signer
      })
    }
  }

  if (name !== "" && options.verify) yield* requireResolvesBack(reader, name, target, [chainId])

  const data = isAddressEqual(target, signer)
    ? encodeFunctionData({ abi: Abis.v1.l2ReverseRegistrar, functionName: "setName", args: [name] })
    : encodeFunctionData({ abi: Abis.v1.l2ReverseRegistrar, functionName: "setNameForAddr", args: [target, name] })

  return onePlan(chainId, signer, target, name, { to: registrar, data, value: BigInt(0) })
})

/**
 * Relays a claim from `PrimaryName.signClaim` on one of its chains, sent by any account. The chain is `coin`, or the
 * claim's only chain.
 *
 * @internal
 */
export const claimPlan = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  account: Address | undefined,
  options: PrimaryName.set.ClaimOptions
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { claim, signature } = options
  const invalidCoin = (detail: string) =>
    new InputError.InputError({
      reason: new InputError.InvalidCoinType({ input: options.coin, detail }),
      ...reader.context
    })

  const chainId = options.coin === undefined
    ? claim.chainIds.length === 1 ? claim.chainIds[0] : undefined
    : Coin.toChainId(yield* primaryNameCoinType(options.coin, reader.ens.chain.id, reader.context)) ?? undefined
  if (chainId === undefined) return yield* invalidCoin("the claim covers several chains; pass `coin` to choose one")
  if (!claim.chainIds.includes(chainId)) {
    return yield* invalidCoin(`the claim covers chains ${claim.chainIds.join(", ")}, not chain ${chainId}`)
  }

  const registrar = yield* l2Registrar(reader, chainId)
  yield* Effect.fromResult(Reader.on(reader, chainId))
  // The registrar's address is part of the signed message, so another registrar rejects it.
  if (!isAddressEqual(registrar, claim.registrar)) {
    return yield* new AuthorizationError.AuthorizationError({
      reason: new AuthorizationError.SignatureInvalid({
        detail: `the claim was signed for the reverse registrar ${claim.registrar}, not chain ${chainId}'s`
      }),
      ...reader.context,
      chainId
    })
  }

  if (claim.name !== "" && options.verify !== false) {
    yield* requireResolvesBack(reader, claim.name, claim.address, [chainId])
  }

  const coinTypes = yield* Effect.fromResult(
    Result.all(claim.chainIds.map((id) => Coin.fromChainId(id, reader.context)))
  )
  const expiry = BigInt(claim.expiry)
  const data = claim.owner === undefined
    ? encodeFunctionData({
      abi: Abis.v1.l2ReverseRegistrar,
      functionName: "setNameForAddrWithSignature",
      args: [claim.address, expiry, claim.name, coinTypes, signature]
    })
    : encodeFunctionData({
      abi: Abis.v1.l2ReverseRegistrar,
      functionName: "setNameForOwnableWithSignature",
      args: [claim.address, claim.owner, expiry, claim.name, coinTypes, signature]
    })

  return onePlan(chainId, account, claim.address, claim.name, { to: registrar, data, value: BigInt(0) })
})
