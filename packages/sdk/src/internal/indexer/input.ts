import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Str from "effect/String"
import { type Address, getAddress } from "viem"
import { namehash } from "viem/ens"

import type * as CoinType from "../../CoinType.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as IndexerModel from "../../IndexerModel.ts"
import * as InputError from "../../InputError.ts"
import * as Coin from "../coinType/coinType.ts"
import { invalidName, normalize } from "../name/normalize.ts"

// Whether the last labels of `labels` are `parent`, compared by namehash so encoded labels (`[<labelhash>]`) match.
const isUnder = (labels: ReadonlyArray<string>, parent: string): boolean => {
  const depth = Str.split(".")(parent).length

  return labels.length >= depth && namehash(Arr.join(labels.slice(-depth), ".")) === namehash(parent)
}

/**
 * The namespace a normalized name belongs to: Basenames are the subnames of `base.eth` on mainnet (`basetest.eth` on
 * Sepolia), whose labels may also be encoded. `base.eth` itself is an ENS name, but its children are Basenames.
 *
 * @internal
 */
export const namespaceOf = (ens: Ensforge.Ensforge, name: string, children = false): IndexerModel.Namespace => {
  const parent = ens.deployment.namespaces?.basenames?.parent
  const labels = Str.split(".")(name)
  if (parent === undefined || !isUnder(labels, parent)) return "ens"

  return children || labels.length > Str.split(".")(parent).length ? "basenames" : "ens"
}

// The L2 namespaces no indexer serves: their names live only on their L2.
const unindexed = [["linea", "Linea Names"], ["celonames", "Celonames"]] as const

/**
 * A name normalized, with its namespace (`namespace` wins over the inferred one). With `children`, the read is about
 * the name's children, so a parent's namespace is its children's.
 *
 * **Details**
 *
 * - The root fails with `InputError` (`InvalidName`): no indexer reads it.
 * - A name of an L2 namespace no indexer serves (Linea Names, Celonames) fails with `IndexerError`
 *   (`IndexerUnsupported`) instead of reading as unknown. With `children`, so does its parent, whose children live on
 *   the L2.
 *
 * @internal
 */
export const nameInput = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  name: string,
  namespace: IndexerModel.Namespace | undefined,
  context: EnsforgeError.Context,
  children = false
): Effect.fn.Return<
  { readonly name: string; readonly namespace: IndexerModel.Namespace },
  InputError.InputError | IndexerError.IndexerError
> {
  const normalized = yield* Effect.fromResult(normalize(name, context))
  if (normalized === "") return yield* invalidName(name, { detail: "indexers do not read the root" }, context)

  if (namespace === undefined) {
    const labels = Str.split(".")(normalized)
    for (const [id, family] of unindexed) {
      const parent = ens.deployment.namespaces?.[id]?.parent
      if (parent === undefined || !isUnder(labels, parent)) continue
      if (!children && labels.length === Str.split(".")(parent).length) continue

      return yield* new IndexerError.IndexerError({
        reason: new IndexerError.IndexerUnsupported({
          detail: `no indexer serves ${family}; read ${normalized} on-chain with Name.get and Records.get`
        }),
        ...context,
        ensName: normalized
      })
    }
  }

  return { name: normalized, namespace: namespace ?? namespaceOf(ens, normalized, children) }
})

/**
 * A name filter, normalized.
 *
 * @internal
 */
export const optionalName = (
  name: string | undefined,
  context: EnsforgeError.Context
): Effect.Effect<string | undefined, InputError.InputError> =>
  name === undefined ? Effect.undefined : Effect.fromResult(normalize(name, context))

/**
 * An EVM address, checksummed.
 *
 * @internal
 */
export const address = (input: string, context: EnsforgeError.Context): Effect.Effect<Address, InputError.InputError> =>
  Effect.map(
    Effect.fromResult(Coin.encodeAddress(BigInt(60), input, undefined, context)),
    (lowercase) => getAddress(lowercase)
  )

/**
 * An address filter, checksummed.
 *
 * @internal
 */
export const optionalAddress = (
  input: string | undefined,
  context: EnsforgeError.Context
): Effect.Effect<Address | undefined, InputError.InputError> =>
  input === undefined ? Effect.undefined : address(input, context)

/**
 * A contract, on the client's chain unless `chainId` says otherwise.
 *
 * @internal
 */
export const contract = (
  ens: Ensforge.Ensforge,
  input: { readonly address: string; readonly chainId?: number | undefined },
  context: EnsforgeError.Context
): Effect.Effect<IndexerModel.ContractRef, InputError.InputError> =>
  Effect.map(address(input.address, context), (checksummed) => ({
    chainId: input.chainId ?? ens.chain.id,
    address: checksummed
  }))

/**
 * A coin as its coin type: a symbol, `{ chainId }` or a coin type. Only a symbol loads the coin registry.
 *
 * @internal
 */
export const coinType = Effect.fnUntraced(function*(
  coin: CoinType.Input | undefined,
  context: EnsforgeError.Context
): Effect.fn.Return<bigint | undefined, InputError.InputError> {
  if (coin === undefined || Predicate.isBigInt(coin)) return coin
  if (Predicate.isObject(coin)) return yield* Effect.fromResult(Coin.fromChainId(coin.chainId, context))

  const registry = yield* Effect.promise(() => import("../coinType/registry.ts"))

  return yield* Effect.fromResult(registry.fromInput(coin, context))
})

/**
 * `InputError` (`InvalidArgument`) for an option that is not valid.
 *
 * @internal
 */
export const invalidArgument = (
  argument: string,
  input: unknown,
  detail: string,
  context: EnsforgeError.Context
): InputError.InputError =>
  new InputError.InputError({ reason: new InputError.InvalidArgument({ argument, input, detail }), ...context })
