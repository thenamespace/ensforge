import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import { deployedEarlier } from "../plan/earlier.ts"
import { hasCode } from "../reverse/calls.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { deployPermissionedResolver } from "./deploy.ts"

/**
 * An account's shared PermissionedResolver: its address, its deployment when it has no code yet, and a warning when
 * it exists without every role for every writer.
 *
 * @internal
 */
export interface AccountResolver {
  readonly address: Address
  readonly deploy: Plan.Call | undefined
  readonly warnings: ReadonlyArray<Plan.Warning>
}

/**
 * The shared PermissionedResolver of `account` (the signer, or the account a route sends as): the proxy `account`
 * deploys with `ownedResolverSalt(account)`, the address the ENS app uses for a wallet or an HCA (L3, L41).
 *
 * **Details**
 *
 * A resolver that exists but does not give every writer `Role.all` was deployed by ensforge 1.0 or 1.1. Its roles
 * cannot be widened, so it stays in use with `RESOLVER_ROLES_PARTIAL`.
 *
 * One an earlier write of the same send deploys is not deployed again: its writers are the same.
 *
 * @internal
 */
export const accountResolver = Effect.fnUntraced(function*(
  reader: Reader,
  v2: Deployments.V2,
  options: { readonly account: Address; readonly writers: ReadonlyArray<Address> }
): Effect.fn.Return<AccountResolver, EnsforgeError.EnsforgeError> {
  const deployment = deployPermissionedResolver(v2, {
    deployer: options.account,
    writers: options.writers,
    grants: [],
    salt: VerifiableProxy.ownedResolverSalt(options.account),
    records: []
  })
  if (deployedEarlier(reader, deployment.address)) {
    return { address: deployment.address, deploy: undefined, warnings: [] }
  }
  if (!(yield* hasCode(reader, deployment.address))) {
    return { address: deployment.address, deploy: deployment.call, warnings: [] }
  }

  const complete = yield* Effect.forEach(
    options.writers,
    (writer) =>
      readContractOrUndefined(reader, {
        address: deployment.address,
        abi: Abis.v2.permissionedResolver,
        functionName: "hasRootRoles",
        args: [Roles.enhancedAccessControl.allRoles, writer]
      }),
    { concurrency: "unbounded" }
  )
  if (complete.every((holds) => holds === true)) return { address: deployment.address, deploy: undefined, warnings: [] }

  return {
    address: deployment.address,
    deploy: undefined,
    warnings: [{
      code: "RESOLVER_ROLES_PARTIAL",
      message: `The shared resolver ${deployment.address} was deployed by ensforge 1.0 or 1.1 without every role. `
        + "ensforge still writes its records, but the ENS app does not use it, and its roles cannot be widened."
    }]
  }
})
