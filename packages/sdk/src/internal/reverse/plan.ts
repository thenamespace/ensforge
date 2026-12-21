import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData, isAddressEqual, namehash, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { nonZero } from "../address.ts"
import { isSignerHca } from "../hca/account.ts"
import { requireHca } from "../hca/deployment.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { defaultNameCall, ethClearCall, ethNameCalls, v1Contracts } from "./calls.ts"
import { ethCoinType, reverseName } from "./coin.ts"

/**
 * Which reverse record a write is for: `addr.reverse`, `default.reverse`, or both.
 *
 * @internal
 */
export type Scope = "eth" | "default" | "all"

/**
 * A reverse write on Ethereum: the calls the sender runs, and the calls only the signer can send itself.
 *
 * @internal
 */
export interface ReverseCalls {
  readonly calls: ReadonlyArray<Plan.Call>
  readonly signerCalls: ReadonlyArray<Plan.Call>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

/**
 * The calls that set (`name`) or clear (`""`) `target`'s primary name in `scope`, sent by `sender`: the signer, or
 * the account a route sends as.
 *
 * - `"eth"` writes `addr.reverse`. Clearing removes the node's resolver, so the `default.reverse` name applies on
 *   Ethereum again.
 * - `"default"` writes `default.reverse`. Setting it also clears an `addr.reverse` entry holding another name, which
 *   would hide it on Ethereum. Clearing leaves `addr.reverse` alone.
 * - `"all"` sets like `"default"`, and clears both.
 *
 * Reverse registrars name `msg.sender`, so a route sending as another account cannot name the signer: those calls go
 * to the signer, with a warning. Through the signer's own HCA, the adapters' HCA entry points name the signer
 * (`setNameWithHCA`, `claimWithHCA`); only setting an `addr.reverse` name has none, and goes to the signer.
 *
 * @internal
 */
export const reverseCalls = Effect.fnUntraced(function*(
  reader: Reader,
  options: {
    readonly target: Address
    readonly signer: Address
    readonly sender: Address
    readonly scope: Scope
    readonly name: string
  }
): Effect.fn.Return<ReverseCalls, EnsforgeError.EnsforgeError> {
  const { target, signer, scope, name } = options
  const routedForSigner = !isAddressEqual(options.sender, signer) && isAddressEqual(target, signer)
  const hca = Result.getOrUndefined(requireHca(reader.ens, reader.chainId))
  // The adapters name the owner the HCA factory certifies for a calling HCA (`…WithHCA`).
  const viaHca = routedForSigner && hca !== undefined && isSignerHca(hca, signer, options.sender)
  const sender = routedForSigner ? signer : options.sender
  const set = name !== ""

  // On Ethereum, an `addr.reverse` node with a resolver answers from it, even with an empty name: only a node without
  // one falls back to the `default.reverse` name. Setting the default clears an entry with another name; clearing
  // everything clears any entry.
  const shadow = scope === "eth" || (scope === "default" && !set) ? undefined : yield* Effect.gen(function*() {
    const node = namehash(reverseName(target, ethCoinType))
    const resolver = nonZero(
      yield* readContract(reader, {
        address: (yield* v1Contracts(reader)).registry,
        abi: Abis.v1.ensRegistry,
        functionName: "resolver",
        args: [node]
      })
    )
    if (resolver === null) return undefined

    // A resolver without `name`, or one that reverts, hides the default all the same.
    return yield* readContractOrUndefined(reader, {
      address: resolver,
      abi: Abis.v1.publicResolver,
      functionName: "name",
      args: [node]
    }).pipe(Effect.map((stored) => stored ?? null))
  })
  const clearShadow = shadow !== undefined && (set ? shadow !== name : scope === "all")

  // `addr.reverse` has no HCA entry point to set a name with: that one stays the signer's.
  if (viaHca && !(scope === "eth" && set)) {
    const v2 = reader.ens.deployment.v2?.contracts
    if (v2 !== undefined) {
      return {
        calls: [
          ...(scope === "eth" ? [] : [{
            to: v2.defaultReverseRegistrarAdapter,
            data: encodeFunctionData({
              abi: Abis.v2.defaultReverseRegistrarAdapter,
              functionName: "setNameWithHCA",
              args: [target, name]
            }),
            value: BigInt(0)
          }]),
          ...(scope === "eth" || clearShadow
            ? [{
              to: v2.reverseRegistrarAdapter,
              data: encodeFunctionData({
                abi: Abis.v2.reverseRegistrarAdapter,
                functionName: "claimWithHCA",
                args: [target, zeroAddress]
              }),
              value: BigInt(0)
            }]
            : [])
        ],
        signerCalls: [],
        warnings: []
      }
    }
  }

  const calls = scope === "eth"
    ? set
      ? yield* ethNameCalls(reader, target, sender, name)
      : [yield* ethClearCall(reader, target, sender, "registrar")]
    : [
      yield* defaultNameCall(reader, target, sender, name),
      ...(clearShadow ? [yield* ethClearCall(reader, target, sender, "namer")] : [])
    ]
  if (!routedForSigner) return { calls, signerCalls: [], warnings: [] }

  return {
    calls: [],
    signerCalls: calls,
    warnings: [{
      code: "PRIMARY_NAME_ROUTED_TO_SIGNER",
      message: "Reverse registrars name the account that calls them, so the wallet sends this change itself."
    }]
  }
})
