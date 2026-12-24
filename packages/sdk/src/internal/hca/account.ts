import * as Abis from "@ensforge/contracts/Abis"
import * as HcaSession from "@ensforge/contracts/HcaSession"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Effect from "effect/Effect"
import { type Address, getAddress, isAddressEqual } from "viem"
import { getBalance } from "viem/actions"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import { nonZero, sameAddress } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { hasCode } from "../reverse/calls.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { type HcaContracts, requireHca } from "./deployment.ts"

/**
 * The fields of an `Hca.Account`: internal code reads them, and the public functions build the class from them, so
 * the class stays in `Hca.ts` without an import cycle.
 *
 * @internal
 */
export type AccountFields = { readonly [K in keyof Hca.Account]: Hca.Account[K] }

/**
 * The HCA address of `owner`: the proxy the HCA factory deploys through its own VerifiableFactory (D4), not the
 * deployment's general one. Pure: the HCA, the route and the reverse and migration planners share it.
 *
 * @internal
 */
export const predictAddress = (contracts: HcaContracts, owner: Address): Address =>
  VerifiableProxy.predictAddress({
    factory: contracts.proxyFactory,
    deployer: contracts.factory,
    salt: VerifiableProxy.hcaDeploymentSalt({ owner, implementation: contracts.implementation })
  })

/**
 * Whether `candidate` is the HCA of `signer`, by address: the reverse and migration planners use it to tell a write
 * routed through the signer's HCA.
 *
 * @internal
 */
export const isSignerHca = (contracts: HcaContracts, signer: Address, candidate: Address): boolean =>
  isAddressEqual(predictAddress(contracts, signer), candidate)

/**
 * What an HCA is and who controls it, deployed or predicted, read with `reader`.
 *
 * **Details**
 *
 * Every read of a deployed account may revert (a contract that is not an HCA); a revert leaves the fact unknown,
 * which shows as a problem. The implementation comes from the HCA's VerifiableFactory, which checks the proxy's
 * CREATE2 address first, never from the account itself (L43).
 *
 * @internal
 */
export const readAccountAt = Effect.fnUntraced(function*(
  reader: Reader.Reader,
  contracts: HcaContracts,
  options: { readonly address?: Address | undefined; readonly owner?: Address | undefined }
): Effect.fn.Return<AccountFields, EnsforgeError.EnsforgeError> {
  const predicted = options.owner === undefined ? undefined : predictAddress(contracts, options.owner)
  // Callers pass one of the two.
  const address = (options.address ?? predicted) as Address
  const undeployed = {
    address,
    owner: options.owner ?? null,
    deployed: false,
    authorizedOwner: null,
    accountId: null,
    implementation: null,
    initialImplementation: contracts.implementation,
    sessionNonce: BigInt(0),
    upgradeSet: contracts.upgradeSet
  }
  const mismatch = predicted !== undefined && !isAddressEqual(predicted, address)
  if (!(yield* hasCode(reader, address))) {
    return { ...undeployed, problems: mismatch ? ["address-mismatch"] : [] }
  }

  const hca = { address, abi: Abis.v2.standaloneSingleOwnerHca } as const
  const { accountId, authorized, implementation, state } = yield* Effect.all({
    state: readContractOrUndefined(reader, { ...hca, functionName: "ownerAndSessionNonce" }),
    accountId: readContractOrUndefined(reader, { ...hca, functionName: "accountId" }),
    implementation: readContractOrUndefined(reader, {
      address: contracts.proxyFactory.address,
      abi: Abis.v2.verifiableFactory,
      functionName: "verifyContract",
      args: [address]
    }),
    authorized: readContractOrUndefined(reader, {
      address: contracts.factory,
      abi: Abis.v2.standaloneHcaFactory,
      functionName: "authorizedOwnerOf",
      args: [address]
    })
  }, { concurrency: "unbounded" })

  const owner = state === undefined ? null : nonZero(getAddress(state[0]))
  const current = nonZero(implementation)
  const authorizedOwner = nonZero(authorized)
  const trusted = current !== null && (
    isAddressEqual(current, contracts.implementation)
    || (yield* readContractOrUndefined(reader, {
        address: contracts.upgradeSet,
        abi: Abis.v2.permissionedAddressSet,
        functionName: "includes",
        args: [current]
      })) === true
  )

  // An address alone checks the owner against itself; an owner given checks the account is theirs.
  const expected = options.owner ?? owner
  const problems: Array<Hca.Problem> = []
  if (mismatch) problems.push("address-mismatch")
  if (owner === null) problems.push("owner-unavailable")
  else if (expected !== null && !isAddressEqual(owner, expected)) problems.push("owner-mismatch")
  if (accountId !== HcaSession.accountId) problems.push("unknown-account")
  if (!trusted) problems.push("untrusted-implementation")
  if (authorizedOwner === null || (owner !== null && !sameAddress(authorizedOwner, owner))) {
    problems.push("not-certified")
  }

  return {
    ...undeployed,
    owner,
    deployed: true,
    authorizedOwner,
    accountId: accountId ?? null,
    implementation: current,
    sessionNonce: state === undefined ? BigInt(0) : BigInt(state[1]),
    problems
  }
})

/**
 * The HCA at `address`, or `owner`'s HCA, on `chainId` at its latest block.
 *
 * @internal
 */
export const readAccount = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  chainId: number,
  options: { readonly address?: Address | undefined; readonly owner?: Address | undefined }
): Effect.fn.Return<AccountFields, EnsforgeError.EnsforgeError> {
  const contracts = yield* Effect.fromResult(requireHca(ens, chainId))
  const reader = yield* Effect.fromResult(Reader.make(ens, {}, { chainId }))

  return yield* readAccountAt(reader, contracts, options)
})

/**
 * The ETH the HCA at `address` holds on `chainId`.
 *
 * @internal
 */
export const readBalance = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  chainId: number,
  address: Address
): Effect.fn.Return<bigint, EnsforgeError.EnsforgeError> {
  const reader = yield* Effect.fromResult(Reader.make(ens, {}, { chainId, account: address }))

  return yield* Effect.tryPromise({
    try: () => getBalance(reader.client, { address }),
    catch: (cause) => fromViem(cause, { ...reader.context, functionName: "eth_getBalance" })
  })
})
