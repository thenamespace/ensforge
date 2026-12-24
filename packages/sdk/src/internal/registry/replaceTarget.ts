import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Address, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type { Grant } from "../grants.ts"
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
  /** How many accounts hold each role on it, in the role's own nybble. */
  readonly counts: bigint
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

// How many accounts hold each role on `resource`, in the role's own nybble.
const assigneeCounts = (reader: Reader, registry: Address, resource: bigint) =>
  Effect.map(
    readContract(reader, {
      address: registry,
      abi: Abis.v2.permissionedRegistry,
      contractKind: "registry",
      functionName: "getAssigneeCount",
      args: [resource, Roles.enhancedAccessControl.allRoles]
    }),
    ([counts]) => counts
  )

// Whether the new registry gives only roles `grants` give too: a role revoked on the old one since an earlier run
// copied it, or an account the old one never listed, would come back with the switch.
const givesOnly = (counts: bigint, roles: ReadonlyArray<bigint>, grants: ReadonlyArray<Grant>): boolean =>
  counts === Arr.reduce(
    grants,
    BigInt(0),
    (total, grant, index) => total + (grant.roleBitmap & (roles[index] ?? BigInt(0)))
  )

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
  const { resolver, subregistry, roles, counts } = yield* Effect.all({
    resolver: readContract(reader, { ...contract, functionName: "getResolver", args: [subname.label] }),
    subregistry: readContract(reader, { ...contract, functionName: "getSubregistry", args: [subname.label] }),
    roles: rolesOf(reader, registry, subname.labelId, Arr.map(subname.grants, (grant) => grant.account)),
    counts: assigneeCounts(reader, registry, subname.labelId)
  }, { concurrency: "unbounded" })

  return {
    status: registered ? "registered" : "reserved",
    owner: registered ? state.latestOwner : zeroAddress,
    expiry: state.expiry,
    resolver,
    subregistry,
    roles,
    counts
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
 * owner or status than `old`'s fails: the copy cannot tell which one is right. So do roles it gives that `old` no
 * longer does. Otherwise `InvalidArgument`.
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
  const { rootRoles, rootCounts, senderRoles, held } = yield* Effect.all({
    rootRoles: rolesOf(reader, registry, BigInt(0), Arr.map(others, (grant) => grant.account)),
    rootCounts: assigneeCounts(reader, registry, BigInt(0)),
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

  const revived = !givesOnly(rootCounts, [...rootRoles, senderRoles], [
      ...others,
      { account: sender, roleBitmap: senderRoles }
    ])
    ? "at its root"
    : Option.getOrUndefined(Option.map(
      Arr.findFirst(source.subnames, (subname, index) => {
        const current = held[index]

        return current !== undefined && !givesOnly(current.counts, current.roles, subname.grants)
      }),
      ({ label }) => `on ${label}.${options.name}`
    ))
  if (revived !== undefined) {
    return yield* invalid(
      `it gives roles ${revived} that the old registry no longer does; replace again without \`registry\``
    )
  }

  return { address: registry, parentSet: parent !== null, senderRoles, held }
})
