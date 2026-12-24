import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import { deployedEarlier, requireLanded, staleBy } from "../plan/earlier.ts"
import { describe } from "../resolver/describe.ts"
import { sharesResolver } from "../resolver/plannedRecords.ts"
import { resolverSharing } from "../resolver/sharing.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Loaded } from "./load.ts"

/**
 * The calls that hand a name's record control over around its transfer, and what the plan should say about it.
 *
 * @internal
 */
export interface RecordControl {
  readonly before: ReadonlyArray<Plan.Call>
  readonly after: ReadonlyArray<Plan.Call>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

const refused = (reader: Reader, detail: string, hint?: string) =>
  new InputError.InputError({
    reason: new InputError.InvalidArgument({
      argument: "records",
      input: "handover",
      detail: hint === undefined ? detail : `${detail}; ${hint}`
    }),
    ...reader.context
  })

const retained = (resolver: Address, name: string): Plan.Warning => ({
  code: "RECORD_CONTROL_RETAINED",
  message:
    `The sender keeps its roles on ${resolver} and can still change the records of ${name}; pass \`records: "handover"\` to move them.`
})

/**
 * What `records` does to a transferred ENSv2 name's PermissionedResolver. Its roles belong to accounts, not to the
 * registry's token holder, so the sender keeps them after the transfer.
 *
 * - `"keep"`: nothing moves; `RECORD_CONTROL_RETAINED` when the sender holds roles there.
 * - `"handover"`: grants the recipient the sender's root roles before the transfer and revokes the sender's after it,
 *   only for a resolver that provably serves the name alone (`resolverSharing`). Refused with `InputError`
 *   (`InvalidArgument`) when there is nothing to hand over or the resolver serves other names. An operator that
 *   transfers a name to itself holds the roles already, so nothing moves.
 *
 * @internal
 */
export const recordControl = Effect.fnUntraced(function*(
  reader: Reader,
  { state, data: { parts } }: Loaded,
  options: { readonly sender: Address | undefined; readonly to: Address; readonly records: "keep" | "handover" }
): Effect.fn.Return<RecordControl, EnsforgeError.EnsforgeError> {
  const { sender, to } = options
  const resolver = state.resolver
  if (resolver !== null && deployedEarlier(reader, resolver)) {
    if (options.records === "handover") yield* requireLanded(reader, resolver)

    return { before: [], after: [], warnings: [retained(resolver, parts.name)] }
  }

  const permissioned = state.protocol === "v2" && resolver !== null && sender !== undefined
    && (yield* describe(reader, resolver, parts.node)).kind === "permissioned-resolver"
  const roles = permissioned && resolver !== null && sender !== undefined
    ? yield* readContract(reader, {
      address: resolver,
      abi: Abis.v2.permissionedResolver,
      functionName: "roles",
      args: [BigInt(0), sender],
      contractKind: "resolver"
    })
    : BigInt(0)

  if (roles === BigInt(0) || resolver === null || sender === undefined) {
    if (options.records === "keep") return { before: [], after: [], warnings: [] }

    return yield* refused(reader, "the sender holds no roles on an ENSv2 PermissionedResolver of the name")
  }
  if (options.records === "keep") {
    return {
      before: [],
      after: [],
      warnings: [retained(resolver, parts.name)]
    }
  }
  // Granting the roles and revoking them from the same account would leave it none.
  if (isAddressEqual(sender, to)) return { before: [], after: [], warnings: [] }

  // The checks below read the resolver as it is now, and an earlier write may give it another name.
  if (sharesResolver(reader, resolver, parts)) {
    return yield* staleBy(
      reader,
      `an earlier write of the same send makes ${resolver} serve another name, whose records \`records: "handover"\` `
        + "would hand over too; give that name a resolver of its own, or transfer without it",
      resolver
    )
  }

  const sharing = yield* resolverSharing(reader, {
    resolver,
    parts,
    accounts: Arr.dedupeWith(
      state.owner === null ? [sender] : [sender, state.owner],
      (a, b) => isAddressEqual(a, b)
    )
  })
  if (sharing.problem !== undefined) {
    return yield* refused(
      reader,
      sharing.problem,
      "give the name a resolver of its own first, such as one from `Resolver.deploy`"
    )
  }

  const rolesCall = (functionName: "grantRootRoles" | "revokeRootRoles", account: Address): Plan.Call => ({
    to: resolver,
    data: encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName, args: [roles, account] }),
    value: BigInt(0)
  })

  return {
    before: [rolesCall("grantRootRoles", to)],
    after: [rolesCall("revokeRootRoles", sender)],
    warnings: sharing.warnings
  }
})
