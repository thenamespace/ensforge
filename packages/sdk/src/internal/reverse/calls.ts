import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, type Hex, isAddressEqual, namehash, zeroAddress } from "viem"
import { getCode } from "viem/actions"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { sameAddress } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import { blockOf, type Reader } from "../rpc/reader.ts"
import { ethCoinType, reverseName } from "./coin.ts"

const call = (to: Address, data: Hex): Plan.Call => ({ to, data, value: BigInt(0) })

const unsupported = (reader: Reader, feature: string) =>
  new ConfigError.ConfigError({ reason: new ConfigError.UnsupportedOnDeployment({ feature }), ...reader.context })

/**
 * The ENSv1 contracts reverse writes go through, or `UnsupportedOnDeployment` on a deployment without ENSv1.
 *
 * @internal
 */
export const v1Contracts = (reader: Reader) => {
  const contracts = reader.ens.deployment.v1?.contracts

  return contracts === undefined
    ? Effect.fail(unsupported(reader, "Primary names on Ethereum"))
    : Effect.succeed(contracts)
}

const adapterOf = (
  reader: Reader,
  key: "reverseRegistrarAdapter" | "defaultReverseRegistrarAdapter",
  feature: string
): Effect.Effect<Address, ConfigError.ConfigError> => {
  const adapter = reader.ens.deployment.v2?.contracts[key]

  return adapter === undefined ? Effect.fail(unsupported(reader, feature)) : Effect.succeed(adapter)
}

/**
 * Whether `address` has code at the read's block: a contract, as opposed to an account.
 *
 * @internal
 */
export const hasCode = (reader: Reader, address: Address): Effect.Effect<boolean, EnsforgeError.EnsforgeError> =>
  Effect.tryPromise({
    try: () => getCode(reader.client, { address, ...blockOf(reader) }),
    catch: (cause) => fromViem(cause, { ...reader.context, contract: address, functionName: "eth_getCode" })
  }).pipe(Effect.map((code) => code !== undefined && code !== "0x"))

/**
 * How `sender` may write `target`'s `addr.reverse` record: as the address itself; through the ENSv1 ReverseRegistrar,
 * as its registry operator, a registrar controller or (for a contract) its Ownable owner; or, for a contract, as its
 * ENSv2 ContractNamer through the adapter. Anyone else is `NotApproved`.
 */
const ethAuthority = Effect.fnUntraced(function*(
  reader: Reader,
  target: Address,
  sender: Address
): Effect.fn.Return<"self" | "registrar" | "namer", EnsforgeError.EnsforgeError> {
  if (isAddressEqual(target, sender)) return "self"

  const v1 = yield* v1Contracts(reader)
  const [operator, controller, contract] = yield* Effect.all([
    readContract(reader, {
      address: v1.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "isApprovedForAll",
      args: [target, sender]
    }),
    readContract(reader, {
      address: v1.reverseRegistrar,
      abi: Abis.v1.reverseRegistrar,
      functionName: "controllers",
      args: [sender]
    }),
    hasCode(reader, target)
  ], { concurrency: "unbounded" })
  // A contract without `owner()` or `isContractNamer` reverts, or answers nothing from a fallback (a Safe): it names
  // nobody.
  const [owner, namer] = contract
    ? yield* Effect.all([
      readContractOrUndefined(reader, { address: target, abi: Abis.v2.contractNamer, functionName: "owner" }),
      readContractOrUndefined(reader, {
        address: target,
        abi: Abis.v2.contractNamer,
        functionName: "isContractNamer",
        args: [sender]
      })
    ], { concurrency: "unbounded" })
    : [undefined, false]

  if (operator || controller || sameAddress(owner, sender)) return "registrar"
  if (namer === true) return "namer"

  return yield* new AuthorizationError.AuthorizationError({
    reason: new AuthorizationError.NotApproved({
      detail: `${sender} may not set the primary name of ${target}: only the address itself, its registry operator, `
        + "or for a contract its Ownable owner or ContractNamer may"
    }),
    ...reader.context,
    account: sender
  })
})

/**
 * Sets `target`'s `addr.reverse` name, as `sender`. The ENSv1 ReverseRegistrar names the sender itself, or an address
 * it is authorised for. A contract's ENSv2 ContractNamer instead claims its reverse node through the adapter, which
 * makes the sender the node's owner, then sets the name on the node's resolver: two dependent calls.
 *
 * @internal
 */
export const ethNameCalls = Effect.fnUntraced(function*(
  reader: Reader,
  target: Address,
  sender: Address,
  name: string
): Effect.fn.Return<ReadonlyArray<Plan.Call>, EnsforgeError.EnsforgeError> {
  const v1 = yield* v1Contracts(reader)
  const authority = yield* ethAuthority(reader, target, sender)
  if (authority === "self") {
    return [
      call(
        v1.reverseRegistrar,
        encodeFunctionData({ abi: Abis.v1.reverseRegistrar, functionName: "setName", args: [name] })
      )
    ]
  }

  const resolver = yield* readContract(reader, {
    address: v1.reverseRegistrar,
    abi: Abis.v1.reverseRegistrar,
    functionName: "defaultResolver"
  })
  if (authority === "registrar") {
    return [
      call(
        v1.reverseRegistrar,
        encodeFunctionData({
          abi: Abis.v1.reverseRegistrar,
          functionName: "setNameForAddr",
          args: [target, target, resolver, name]
        })
      )
    ]
  }

  const adapter = yield* adapterOf(reader, "reverseRegistrarAdapter", "Primary names set by a ContractNamer")

  return [
    call(
      adapter,
      encodeFunctionData({ abi: Abis.v2.reverseRegistrarAdapter, functionName: "claim", args: [target, resolver] })
    ),
    call(
      resolver,
      encodeFunctionData({
        abi: Abis.v1.publicResolver,
        functionName: "setName",
        args: [namehash(reverseName(target, ethCoinType)), name]
      })
    )
  ]
})

/**
 * Clears `target`'s `addr.reverse` record, as `sender`, by removing its node's resolver: a node with a resolver, even
 * one answering an empty name, hides the `default.reverse` name on Ethereum. `"namer"` uses the adapter's rule (the
 * address itself, its Ownable owner or its ContractNamer), the rule `default.reverse` writes for other accounts follow.
 *
 * @internal
 */
export const ethClearCall = Effect.fnUntraced(function*(
  reader: Reader,
  target: Address,
  sender: Address,
  rule: "registrar" | "namer"
): Effect.fn.Return<Plan.Call, EnsforgeError.EnsforgeError> {
  const v1 = yield* v1Contracts(reader)
  const authority = isAddressEqual(target, sender)
    ? "self"
    : rule === "namer"
    ? "namer"
    : yield* ethAuthority(reader, target, sender)
  if (authority === "self") {
    return call(
      v1.reverseRegistrar,
      encodeFunctionData({
        abi: Abis.v1.reverseRegistrar,
        functionName: "claimWithResolver",
        args: [target, zeroAddress]
      })
    )
  }
  if (authority === "registrar") {
    return call(
      v1.reverseRegistrar,
      encodeFunctionData({
        abi: Abis.v1.reverseRegistrar,
        functionName: "claimForAddr",
        args: [target, target, zeroAddress]
      })
    )
  }

  const adapter = yield* adapterOf(reader, "reverseRegistrarAdapter", "Primary names set by a ContractNamer")

  return call(
    adapter,
    encodeFunctionData({ abi: Abis.v2.reverseRegistrarAdapter, functionName: "claim", args: [target, zeroAddress] })
  )
})

/**
 * Sets `target`'s `default.reverse` name, as `sender`: the ENSv1 DefaultReverseRegistrar for the sender itself, else
 * the ENSv2 adapter. The registrar names other accounts only for its controllers; the adapter is one, and allows the
 * account's Ownable owner or ContractNamer.
 *
 * @internal
 */
export const defaultNameCall = Effect.fnUntraced(function*(
  reader: Reader,
  target: Address,
  sender: Address,
  name: string
): Effect.fn.Return<Plan.Call, EnsforgeError.EnsforgeError> {
  if (isAddressEqual(target, sender)) {
    return call(
      (yield* v1Contracts(reader)).defaultReverseRegistrar,
      encodeFunctionData({ abi: Abis.v1.defaultReverseRegistrar, functionName: "setName", args: [name] })
    )
  }

  const adapter = yield* adapterOf(reader, "defaultReverseRegistrarAdapter", "Default primary names of other accounts")

  return call(
    adapter,
    encodeFunctionData({ abi: Abis.v2.defaultReverseRegistrarAdapter, functionName: "setName", args: [target, name] })
  )
})
