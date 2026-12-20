import * as Abis from "@ensforge/contracts/Abis"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { callIndexer } from "../indexer/call.ts"
import type { Parts } from "../name/parts.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Whether a PermissionedResolver serves only one name: `problem` says why it may serve others, and `warnings` what
 * could not be checked.
 *
 * @internal
 */
export interface Sharing {
  readonly problem: string | undefined
  readonly warnings: ReadonlyArray<Plan.Warning>
}

/**
 * Checks that the PermissionedResolver `resolver` provably serves only `parts.name` (H10). Its roles cover every name
 * on it, so handing them over gives away every other name's records.
 *
 * **Details**
 *
 * The proof, in order: it is not the shared resolver (`ownedResolverSalt`) of any of `accounts`; it holds no record
 * set, or only the name's (record ids start at 1, and links add none); and the indexer knows no other name on it.
 * Names pointed at it without a record set of their own are visible only to the indexer: without one, or when it
 * fails, the check passes with `RESOLVER_SHARING_UNCHECKED`.
 *
 * @internal
 */
export const resolverSharing = Effect.fnUntraced(function*(
  reader: Reader,
  options: {
    readonly resolver: Address
    readonly parts: Parts
    readonly accounts: ReadonlyArray<Address>
  }
): Effect.fn.Return<Sharing, EnsforgeError.EnsforgeError> {
  const { resolver, parts } = options
  const factory = reader.ens.deployment.v2?.verifiableFactories.resolvers
  const shared = factory !== undefined && Arr.some(options.accounts, (account) =>
    isAddressEqual(
      VerifiableProxy.predictAddress({ factory, deployer: account, salt: VerifiableProxy.ownedResolverSalt(account) }),
      resolver
    ))
  if (shared) {
    return { problem: "the name uses an account's shared resolver, whose roles cover its other names", warnings: [] }
  }

  const contract = { address: resolver, abi: Abis.v2.permissionedResolver, contractKind: "resolver" } as const
  const { count, recordId } = yield* Effect.all({
    count: readContractOrUndefined(reader, { ...contract, functionName: "getRecordCount" }),
    recordId: readContractOrUndefined(reader, { ...contract, functionName: "getRecordId", args: [parts.node] })
  }, { concurrency: "unbounded" })
  if (
    count === undefined || recordId === undefined || count > BigInt(1)
    || (count === BigInt(1) && recordId !== BigInt(1))
  ) {
    return { problem: "the name's resolver holds records of other names, and its roles cover them", warnings: [] }
  }

  const unchecked = (why: string): Sharing => ({
    problem: undefined,
    warnings: [{
      code: "RESOLVER_SHARING_UNCHECKED",
      message: `${why}: names on ${resolver} without records of their own would be handed over too.`
    }]
  })
  if (reader.ens.config.indexer === undefined) {
    return unchecked("The client has no indexer to list the resolver's names")
  }

  const indexed = yield* callIndexer(reader.ens, "getResolver", { chainId: reader.chainId, address: resolver }, {
    ...reader.context
  }).pipe(Effect.option)
  if (indexed._tag === "None") return unchecked("The indexer could not list the resolver's names")

  const names = indexed.value?.names ?? []
  const others = indexed.value?.hasMore === true || Arr.some(names, (name) => name !== parts.name)

  return others
    ? { problem: "other names use the name's resolver, and its roles cover them", warnings: [] }
    : { problem: undefined, warnings: [] }
})
