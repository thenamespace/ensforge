import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Role from "../../Role.ts"
import { requireAddress } from "../address.ts"
import { readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { namesOf } from "./table.ts"
import { locate } from "./target.ts"

/** @internal */
export const get = Effect.fn("Role.get")(function*<const T extends Role.Target>(
  ens: Ensforge.Ensforge,
  options: Role.get.Parameters<T>
): Effect.fn.Return<Role.Assignment<T>, EnsforgeError.EnsforgeError> {
  const context = { operation: "Role.get", ensName: options.name }
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const account = yield* Effect.fromResult(requireAddress(options.account, "account", reader.context))

  const located = yield* locate(reader, options)
  const read = (id: bigint) =>
    readContract({ ...reader, context: { ...reader.context, contract: located.contract } }, {
      address: located.contract,
      abi: Abis.v2.permissionedRegistry,
      functionName: "roles",
      args: [id, account],
      contractKind: options.target
    })

  // Root roles apply to every resource, so a name's roles include them.
  const id = located.anyId ?? located.resource
  const { own, root } = yield* Effect.all({
    own: id === BigInt(0) ? Effect.succeed(BigInt(0)) : read(id),
    root: read(BigInt(0))
  }, { concurrency: "unbounded" })
  const roles = own | root
  const held = namesOf(roles, options.target)

  return {
    contract: located.contract,
    resource: located.resource,
    roles,
    rootRoles: root,
    names: Arr.filter(held, (name) => !Str.endsWith("Admin")(name)),
    admin: Arr.filter(held, Str.endsWith("Admin"))
  }
})
