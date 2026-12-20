import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import { type Address, bytesToHex, encodeFunctionData, type Hex, isAddressEqual } from "viem"

import type * as Plan from "../../Plan.ts"

/**
 * An account and the roles it gets on a new PermissionedResolver, at its root.
 *
 * @internal
 */
export interface Grant {
  readonly account: Address
  readonly roleBitmap: bigint
}

/**
 * The accounts that get every role on a PermissionedResolver `sender` deploys for `owner`. A route's account (an HCA)
 * writes records the signer keeps, so when the signer is the owner both are writers, the route's account first, as in
 * the ENS app (M30). Anyone else deploys for the owner alone.
 *
 * @internal
 */
export const writersOf = (sender: Address, owner: Address, signer: Address): ReadonlyArray<Address> =>
  !isAddressEqual(sender, signer) && isAddressEqual(owner, signer) ? [sender, owner] : [owner]

/**
 * A random 256-bit salt, which never collides with a deployed resolver.
 *
 * @internal
 */
export const randomSalt = (): bigint => BigInt(bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(32))))

/**
 * The `deployProxy` call that deploys a PermissionedResolver from `deployer` with `salt`, and the address it gets.
 * Each writer gets every role (`Role.all`, H7), then `grants` apply; `records` are setter calls run during
 * `initialize`, when role checks do not apply.
 *
 * @internal
 */
export const deployPermissionedResolver = (v2: Deployments.V2, options: {
  readonly deployer: Address
  readonly writers: ReadonlyArray<Address>
  readonly grants: ReadonlyArray<Grant>
  readonly salt: bigint
  readonly records: ReadonlyArray<Hex>
}): { readonly call: Plan.Call; readonly address: Address } => {
  const factory = v2.verifiableFactories.resolvers
  // The full mask, not only the roles defined today: the ENS app requires it, and an account can never grant itself
  // admin roles it was not given here.
  const grants = [
    ...options.writers.map((account) => ({ account, roleBitmap: Roles.enhancedAccessControl.allRoles })),
    ...options.grants
  ]

  return {
    call: {
      to: factory.address,
      data: encodeFunctionData({
        abi: Abis.v2.verifiableFactory,
        functionName: "deployProxy",
        args: [
          v2.implementations.permissionedResolver,
          options.salt,
          encodeFunctionData({
            abi: Abis.v2.permissionedResolver,
            functionName: "initialize",
            args: [grants, options.records]
          })
        ]
      }),
      value: BigInt(0)
    },
    address: VerifiableProxy.predictAddress({ factory, deployer: options.deployer, salt: options.salt })
  }
}
