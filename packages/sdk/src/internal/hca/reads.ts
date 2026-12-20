import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, isAddressEqual } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import * as HcaError from "../../HcaError.ts"
import * as WalletError from "../../WalletError.ts"
import { requireAddress } from "../address.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { type AccountFields, predictAddress as predict, readAccountAt } from "./account.ts"
import { type HcaContracts, requireHca } from "./deployment.ts"

/**
 * The owner a read or write is about: `owner` when given, else the client's account.
 *
 * @internal
 */
export const ownerOf = (
  ens: Ensforge.Ensforge,
  owner: string | undefined,
  context: EnsforgeError.Context
): Result.Result<Address, EnsforgeError.EnsforgeError> => {
  if (owner !== undefined) return requireAddress(owner, "owner", context)
  if (ens.account !== undefined) return Result.succeed(ens.account)

  return Result.fail(new WalletError.WalletError({ reason: new WalletError.WalletNotConfigured({}), ...context }))
}

// What every read starts with: the HCA contracts, a reader, and the account the options name.
const setup = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: Hca.get.Parameters,
  operation: string
): Effect.fn.Return<
  { readonly reader: Reader.Reader; readonly contracts: HcaContracts; readonly account: AccountFields },
  EnsforgeError.EnsforgeError
> {
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation }))
  const contracts = yield* Effect.fromResult(requireHca(ens, reader.chainId))
  const account = options.address === undefined
    ? yield* readAccountAt(reader, contracts, {
      owner: yield* Effect.fromResult(ownerOf(ens, options.owner, reader.context))
    })
    : yield* readAccountAt(reader, contracts, {
      address: yield* Effect.fromResult(requireAddress(options.address, "address", reader.context)),
      ...(options.owner === undefined
        ? {}
        : { owner: yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context)) })
    })

  return {
    reader: { ...reader, context: { ...reader.context, account: account.address } },
    contracts,
    account
  }
})

/** @internal */
export const get = Effect.fn("Hca.get")(function*(
  ens: Ensforge.Ensforge,
  options: Hca.get.Parameters
): Effect.fn.Return<AccountFields, EnsforgeError.EnsforgeError> {
  return (yield* setup(ens, options, "Hca.get")).account
})

/** @internal */
export const verify = Effect.fn("Hca.verify")(function*(
  ens: Ensforge.Ensforge,
  options: Hca.get.Parameters
): Effect.fn.Return<AccountFields, EnsforgeError.EnsforgeError> {
  const { account, reader } = yield* setup(ens, options, "Hca.verify")
  if (account.problems.length > 0) {
    return yield* new HcaError.HcaError({
      reason: new HcaError.HcaNotVerified({ address: account.address, problems: account.problems }),
      ...reader.context
    })
  }

  return account
})

/** @internal */
export const predictAddress = Effect.fn("Hca.predictAddress")(function*(
  ens: Ensforge.Ensforge,
  options: Hca.predictAddress.Parameters
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const context = { operation: "Hca.predictAddress", chainId: ens.chain.id }
  const contracts = yield* Effect.fromResult(requireHca(ens, ens.chain.id))
  const owner = yield* Effect.fromResult(ownerOf(ens, options.owner, context))

  return predict(contracts, owner)
})

/** @internal */
export const getDeposit = Effect.fn("Hca.getDeposit")(function*(
  ens: Ensforge.Ensforge,
  options: Hca.get.Parameters
): Effect.fn.Return<bigint, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, options, { operation: "Hca.getDeposit" }))
  const contracts = yield* Effect.fromResult(requireHca(ens, reader.chainId))
  // The EntryPoint holds deposits for any address, so an undeployed HCA's is read without reading the account.
  const address = options.address === undefined
    ? predict(contracts, yield* Effect.fromResult(ownerOf(ens, options.owner, reader.context)))
    : yield* Effect.fromResult(requireAddress(options.address, "address", reader.context))

  return yield* readContract({ ...reader, context: { ...reader.context, account: address } }, {
    address: contracts.entryPoint,
    abi: Abis.shared.entryPoint,
    functionName: "balanceOf",
    args: [address]
  })
})

/**
 * Whether the HCA can upgrade to `implementation`: the upgrade set approves it, and it accepts the HCA's current
 * implementation as its predecessor.
 *
 * @internal
 */
export const upgradeOf = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  account: AccountFields,
  implementation: Address
): Effect.fn.Return<Hca.getUpgrade.Value, EnsforgeError.EnsforgeError> {
  const current = account.implementation
  if (current === null) return { allowed: false, current, reason: null }
  if (isAddressEqual(current, implementation)) return { allowed: false, current, reason: "same" }

  const { approved, predecessor } = yield* Effect.all({
    approved: readContract(reader, {
      address: account.upgradeSet,
      abi: Abis.v2.permissionedAddressSet,
      functionName: "includes",
      args: [implementation]
    }),
    // An implementation that is not an HCA has no `canUpgradeFrom`, and accepts nothing.
    predecessor: readContractOrUndefined(reader, {
      address: implementation,
      abi: Abis.v2.standaloneSingleOwnerHca,
      functionName: "canUpgradeFrom",
      args: [current]
    })
  }, { concurrency: "unbounded" })
  const allowed = approved && predecessor === true

  return { allowed, current, reason: allowed ? "approved" : "not-approved" }
})

/** @internal */
export const getUpgrade = Effect.fn("Hca.getUpgrade")(function*(
  ens: Ensforge.Ensforge,
  options: Hca.getUpgrade.Parameters
): Effect.fn.Return<Hca.getUpgrade.Value, EnsforgeError.EnsforgeError> {
  const { account, reader } = yield* setup(ens, options, "Hca.getUpgrade")
  const implementation = yield* Effect.fromResult(
    requireAddress(options.implementation, "implementation", reader.context)
  )

  return yield* upgradeOf(reader, account, implementation)
})
