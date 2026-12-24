import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Whether `registry` is a WrapperRegistry, the subregistry of a locked name migrated from the NameWrapper.
 *
 * @internal
 */
export const isWrapperRegistry = (
  reader: Reader,
  registry: Address
): Effect.Effect<boolean, EnsforgeError.EnsforgeError> =>
  readContract(reader, {
    address: registry,
    abi: Abis.shared.erc165,
    functionName: "supportsInterface",
    args: [InterfaceIds.registry.wrapperRegistry],
    contractKind: "registry"
  })

/**
 * The account a WrapperRegistry stores the root roles of `holder` under. The name's owner, and every operator it
 * approved, read as holding the roles of the parent registry's address (`WrapperRegistry._getRoles`), while a
 * revocation changes the account it is given: revoking from the owner itself changes nothing.
 *
 * **Details**
 *
 * An operator holds the roles only through the owner's approval, so there is nothing to revoke from it:
 * `InvalidRoles`.
 *
 * @internal
 */
export const storedRootHolder = Effect.fnUntraced(function*(
  reader: Reader,
  registry: Address,
  holder: Address
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const [parent, label] = yield* readContract(reader, {
    address: registry,
    abi: Abis.v2.permissionedRegistry,
    functionName: "getParent",
    contractKind: "registry"
  })
  if (isAddressEqual(parent, zeroAddress)) return holder

  const contract = { address: parent, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const owner = yield* readContract(reader, { ...contract, functionName: "findOwner", args: [label] })
  if (isAddressEqual(owner, holder)) return parent

  const operator = yield* readContract(reader, {
    ...contract,
    functionName: "isApprovedForAll",
    args: [owner, holder]
  })
  if (!operator) return holder

  return yield* new InputError.InputError({
    reason: new InputError.InvalidRoles({
      input: holder,
      detail: `it holds them only as an operator of ${owner}: revoke that approval, or the owner's roles`
    }),
    ...reader.context
  })
})
