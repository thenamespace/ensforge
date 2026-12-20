import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import {
  type Address,
  encodePacked,
  getAbiItem,
  getAddress,
  type Hex,
  isAddress,
  isAddressEqual,
  keccak256,
  toFunctionSelector
} from "viem"
import { signMessage } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as PrimaryName from "../../PrimaryName.ts"
import * as WalletError from "../../WalletError.ts"
import * as Coin from "../coinType/coinType.ts"
import { stateOf } from "../ensforge/ensforge.ts"
import { addressOf } from "../ensforge/wallet.ts"
import { fromViem } from "../errors/fromViem.ts"
import { invalidName, normalize } from "../name/normalize.ts"
import { blockTimestamp } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { l2Registrar, requireResolvesBack } from "./l2.ts"

/**
 * The L2 reverse registrar rejects a claim that expires more than an hour after its block time
 * (`SignatureExpiryTooHigh`).
 *
 * @internal
 */
export const maxExpiresIn = BigInt(3600)

const selectorOf = (name: "setNameForAddrWithSignature" | "setNameForOwnableWithSignature") =>
  toFunctionSelector(getAbiItem({ abi: Abis.v1.l2ReverseRegistrar, name }))

/**
 * The message the `L2ReverseRegistrar` checks a claim's signature against, before EIP-191 prefixing: the registrar,
 * the function, the account (and its Ownable owner), the expiry, the name and the coin types, packed.
 *
 * @internal
 */
export const claimMessage = (
  claim: PrimaryName.signClaim.Claim,
  context?: EnsforgeError.Context
): Result.Result<Hex, InputError.InputError> =>
  Result.map(Result.all(Arr.map(claim.chainIds, (chainId) => Coin.fromChainId(chainId, context))), (coinTypes) => {
    const expiry = BigInt(claim.expiry)

    return keccak256(
      claim.owner === undefined
        ? encodePacked(
          ["address", "bytes4", "address", "uint256", "string", "uint256[]"],
          [claim.registrar, selectorOf("setNameForAddrWithSignature"), claim.address, expiry, claim.name, coinTypes]
        )
        : encodePacked(
          ["address", "bytes4", "address", "address", "uint256", "string", "uint256[]"],
          [
            claim.registrar,
            selectorOf("setNameForOwnableWithSignature"),
            claim.address,
            claim.owner,
            expiry,
            claim.name,
            coinTypes
          ]
        )
    )
  })

/**
 * Checks a claim's input before anything is read: chains in ascending order, each an L2 with a reverse registrar, all
 * sharing one registrar; an expiry within the registrar's hour; a normalized name without encoded labels; an address.
 *
 * @internal
 */
export const validateClaim = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  options: PrimaryName.signClaim.Parameters
): Effect.fn.Return<
  { readonly registrar: Address; readonly name: string; readonly address: Address | undefined },
  EnsforgeError.EnsforgeError
> {
  const { chainIds } = options
  const input = (reason: InputError.Reason) => new InputError.InputError({ reason, ...reader.context })
  const invalidChains = (detail: string) => input(new InputError.InvalidCoinType({ input: chainIds, detail }))

  if (chainIds.length === 0) return yield* invalidChains("a claim needs at least one chain")
  if (chainIds.some((chainId, index) => index > 0 && chainId <= (chainIds[index - 1] ?? chainId))) {
    return yield* invalidChains("the chain IDs must be in ascending order, without repeats")
  }
  if (chainIds.includes(reader.ens.chain.id)) {
    return yield* invalidChains(
      `chain ${reader.ens.chain.id} is the ENS chain; set its primary name with \`PrimaryName.set\``
    )
  }

  const registrars = yield* Effect.forEach(chainIds, (chainId) => l2Registrar(reader, chainId))
  const [registrar] = registrars
  if (registrar === undefined || registrars.some((other) => !isAddressEqual(other, registrar))) {
    return yield* invalidChains(
      "the chains have different reverse registrars; sign one claim for mainnet L2s and "
        + "another for testnets"
    )
  }

  const expiresIn = options.expiresIn ?? maxExpiresIn
  if (expiresIn <= BigInt(0) || expiresIn > maxExpiresIn) {
    return yield* input(
      new InputError.InvalidDuration({
        input: expiresIn,
        detail: "a claim must expire within one hour (3600 seconds), the reverse registrars' limit"
      })
    )
  }

  const name = options.name === null ? "" : options.name
  // A primary name is stored as given, and readers show only normalized names without encoded labels (`[af2c…]`).
  if (Result.getOrUndefined(normalize(name)) !== name || Str.includes("[")(name)) {
    return yield* invalidName(options.name, { detail: "a primary name must be normalized, with plain labels" }, {
      ...reader.context
    })
  }

  if (options.address !== undefined && !isAddress(options.address, { strict: false })) {
    return yield* input(new InputError.InvalidAddress({ input: options.address }))
  }

  return { registrar, name, address: options.address === undefined ? undefined : getAddress(options.address) }
})

/** @internal */
export const signClaim = Effect.fn("PrimaryName.signClaim")(function*(
  ens: Ensforge.Ensforge,
  options: PrimaryName.signClaim.Parameters
): Effect.fn.Return<PrimaryName.signClaim.ReturnType, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, {}, { operation: "PrimaryName.signClaim" }))
  const { registrar, name, address: named } = yield* validateClaim(reader, options)

  // EIP-191 messages sign on any chain, so the wallet is not asked to switch.
  const state = stateOf(ens)
  const wallet = yield* state.walletOn(ens.chain.id)
  if (wallet === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}), ...reader.context })
  }
  const account = options.account ?? state.signer ?? wallet.account
  if (account === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.AccountNotFound({}), ...reader.context })
  }
  const signer = addressOf(account)
  const address = named ?? signer

  if (name !== "" && options.verify !== false) yield* requireResolvesBack(reader, name, address, options.chainIds)

  // Counted from the earliest clock among the chains, so the claim is valid on each of them. A chain the client does
  // not reach counts from the ENS chain's clock.
  const timestamps = yield* Effect.forEach(
    options.chainIds,
    (chainId) => blockTimestamp(Result.getOrElse(Reader.on(reader, chainId), () => ({ ...reader, blockTag: "latest" })))
  )
  const now = timestamps.reduce((earliest, timestamp) => timestamp < earliest ? timestamp : earliest)
  const claim: PrimaryName.signClaim.Claim = {
    registrar,
    address,
    ...(isAddressEqual(address, signer) ? {} : { owner: signer }),
    name,
    chainIds: [...options.chainIds],
    expiry: Number(now + (options.expiresIn ?? maxExpiresIn))
  }
  const message = yield* Effect.fromResult(claimMessage(claim, reader.context))
  const signature = yield* Effect.tryPromise({
    try: () => signMessage(wallet, { account, message: { raw: message } }),
    catch: (cause) => fromViem(cause, { ...reader.context, account: signer, functionName: "personal_sign" })
  })

  return { claim, signature }
})
