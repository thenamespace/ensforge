import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { inspect } from "./inspect.ts"
import { registryStatus, rolesOf, type Source, type Subname } from "./replaceSource.ts"

/**
 * What the new registry already holds of a subname: its state, and the roles each of the subname's grants' accounts
 * holds on it, in the grants' order.
 *
 * @internal
 */
export interface Held {
  readonly status: "registered" | "reserved"
  readonly owner: Address
  readonly expiry: bigint
  readonly resolver: Address
  readonly subregistry: Address
  readonly roles: ReadonlyArray<bigint>
}

/**
 * The registry a replacement copies into, as far as an earlier run got: whether its parent is set, the sender's root
 * roles, and what it holds of each source subname (`undefined` for one it lacks), in the source's order.
 *
 * @internal
 */
export interface Target {
  readonly address: Address
  readonly parentSet: boolean
  readonly senderRoles: bigint
  readonly held: ReadonlyArray<Held | undefined>
}

// What `registry` holds of `subname`, or `undefined` when it holds neither a registration nor a reservation of it.
const heldOf = Effect.fnUntraced(function*(
  reader: Reader,
  registry: Address,
  subname: Subname
): Effect.fn.Return<Held | undefined, EnsforgeError.EnsforgeError> {
  const contract = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const

  const state = yield* readContract(reader, { ...contract, functionName: "getState", args: [subname.labelId] })
  if (state.status !== registryStatus.registered && state.status !== registryStatus.reserved) return undefined

  const registered = state.status === registryStatus.registered
  const { resolver, subregistry, roles } = yield* Effect.all({
    resolver: readContract(reader, { ...contract, functionName: "getResolver", args: [subname.label] }),
    subregistry: readContract(reader, { ...contract, functionName: "getSubregistry", args: [subname.label] }),
    roles: rolesOf(reader, registry, subname.labelId, Arr.map(subname.grants, (grant) => grant.account))
  }, { concurrency: "unbounded" })

  return {
    status: registered ? "registered" : "reserved",
    owner: registered ? state.latestOwner : zeroAddress,
    expiry: state.expiry,
    resolver,
    subregistry,
    roles
  }
})

/**
 * Reads `registry`, deployed by an earlier `Registry.replace` of the name whose subregistry is `old`, to continue the
 * replacement into it.
 *
 * **Details**
 *
 * The registry must be a user registry other than `old`, without a parent or with the name's, and give every account
 * but the sender the root roles `old` gives it, as the replacement's deploy does. A subname it holds with another
 * owner or status than `old`'s fails: the copy cannot tell which one is right. Otherwise `InvalidArgument`.
 *
 * @internal
 */
export const readTarget = Effect.fnUntraced(function*(
  reader: Reader,
  options: {
    readonly registry: Address
    readonly old: Address
    readonly parent: { readonly registry: Address; readonly label: string | undefined }
    readonly sender: Address
    readonly source: Source
    readonly name: string
  }
): Effect.fn.Return<Target, EnsforgeError.EnsforgeError> {
  const { registry, sender, source } = options
  const invalid = (detail: string) =>
    new InputError.InputError({
      reason: new InputError.InvalidArgument({ argument: "registry", input: registry, detail }),
      ...reader.context,
      contract: registry
    })
  if (isAddressEqual(registry, options.old)) {
    return yield* invalid(`it is already the subregistry of ${options.name}`)
  }

  const info = yield* inspect(reader, registry, undefined)
  if (info.kind !== "user") return yield* invalid(`it is a ${info.kind} registry, not a user registry`)
  const { parent } = info
  if (
    parent !== null
    && !(isAddressEqual(parent.registry, options.parent.registry) && parent.label === options.parent.label)
  ) {
    return yield* invalid(`its parent is ${parent.label} in ${parent.registry}, not ${options.name}`)
  }

  const others = Arr.filter(source.rootGrants, (grant) => !isAddressEqual(grant.account, sender))
  const contract = { address: registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const { rootRoles, senderRoles, held } = yield* Effect.all({
    rootRoles: rolesOf(reader, registry, BigInt(0), Arr.map(others, (grant) => grant.account)),
    senderRoles: readContract(reader, { ...contract, functionName: "roles", args: [BigInt(0), sender] }),
    held: Effect.forEach(source.subnames, (subname) => heldOf(reader, registry, subname), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })

  const missing = others.find((grant, index) => (grant.roleBitmap & ~(rootRoles[index] ?? BigInt(0))) !== BigInt(0))
  if (missing !== undefined) {
    return yield* invalid(
      `it does not give ${missing.account} the root roles the old registry does, so no replacement of ${options.name} `
        + "deployed it"
    )
  }
  const conflict = source.subnames.find((subname, index) => {
    const current = held[index]

    return current !== undefined
      && (current.status !== subname.status || !isAddressEqual(current.owner, subname.owner))
  })
  if (conflict !== undefined) {
    return yield* invalid(`it holds ${conflict.label}.${options.name} with another owner or status than the old one`)
  }

  return { address: registry, parentSet: parent !== null, senderRoles, held }
})
