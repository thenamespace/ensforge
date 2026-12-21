import * as Effect from "effect/Effect"
import { type Address, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import * as ResolverError from "../../ResolverError.ts"
import type * as Subname from "../../Subname.ts"
import type { Parts } from "../name/parts.ts"
import { requestedResolver } from "../name/write.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { readWriteTarget } from "../records/write/profiles.ts"
import { deployPermissionedResolver, randomSalt, writersOf } from "../resolver/deploy.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Subject } from "./load.ts"

/**
 * The resolver a subname gets.
 *
 * - `address`: the resolver; the zero address for none.
 * - `deploy`: the call that deploys it, when ensforge creates one. Its records are written while it initializes.
 * - `records`: whether the records still need a step of their own on `address`, after the subname exists.
 *
 * @internal
 */
export interface ResolverChoice {
  readonly address: Address
  readonly deploy: Plan.Call | undefined
  readonly records: boolean
}

/**
 * The resolver a created or upserted subname gets: none, the parent's, a given one, the upserted subname's own, ENSv1's
 * public resolver for an ENSv1 subname on a deployment without ENSv2 (M21), or else a new PermissionedResolver
 * granting `owner` every role, with the records written while it initializes.
 *
 * @internal
 */
export const chooseResolver = Effect.fnUntraced(function*(
  reader: Reader,
  { child, parent }: Subject,
  options: Pick<Subname.create.Options, "resolver" | "records">,
  accounts: { readonly owner: Address; readonly sender: Address; readonly signer: Address; readonly exists: boolean }
): Effect.fn.Return<ResolverChoice, EnsforgeError.EnsforgeError> {
  const records = options.records !== undefined
  const resolver = options.resolver

  if (resolver === null) {
    if (records) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidArgument({ argument: "records", detail: "records need a resolver" }),
        ...reader.context
      })
    }

    return { address: zeroAddress, deploy: undefined, records: false }
  }
  if (resolver === "parent") {
    if (parent.state.resolver !== null) return { address: parent.state.resolver, deploy: undefined, records }

    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: parent.state.name, detail: "the parent has no resolver" }),
      ...reader.context
    })
  }
  if (resolver !== undefined) {
    return { address: yield* requestedResolver(reader, child, resolver), deploy: undefined, records }
  }
  // An upsert keeps the subname's resolver rather than deploying another one.
  if (accounts.exists) {
    return child.state.resolver === null && records
      ? yield* new InputError.InputError({
        reason: new InputError.InvalidArgument({
          argument: "records",
          detail: "the subname has no resolver; pass `resolver`"
        }),
        ...reader.context
      })
      : { address: child.state.resolver ?? zeroAddress, deploy: undefined, records }
  }

  // M21: without ENSv2 there is no PermissionedResolver, and an ENSv1 subname gets the public resolver.
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) {
    return { address: yield* requestedResolver(reader, child, "default"), deploy: undefined, records }
  }

  const deployment = deployPermissionedResolver(v2, {
    deployer: accounts.sender,
    writers: writersOf(accounts.sender, accounts.owner, accounts.signer),
    grants: [],
    salt: randomSalt(),
    records: options.records === undefined
      ? []
      : yield* recordCalls(child.data.parts, options.records, { keying: "name" }, reader.context)
  })

  return { address: deployment.address, deploy: deployment.call, records: false }
})

/**
 * The call that writes a subname's records on an existing resolver, keyed as that resolver expects.
 *
 * @internal
 */
export const recordsCall = Effect.fnUntraced(function*(
  reader: Reader,
  resolver: Address,
  parts: Parts,
  records: Omit<Records.Changes, "pubkey">
): Effect.fn.Return<Plan.Call, EnsforgeError.EnsforgeError> {
  const { keying } = yield* readWriteTarget(reader, resolver, parts.node)

  return resolverCall(resolver, yield* recordCalls(parts, records, { keying }, reader.context))
})
