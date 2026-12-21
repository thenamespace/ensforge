import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Result from "effect/Result"
import type { Address } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import * as HcaError from "../../HcaError.ts"

/**
 * The HCA contracts of the client's deployment, and how they are used.
 *
 * @internal
 */
export interface HcaContracts {
  /** `StandaloneHCAFactory`: deploys HCAs and certifies their owners. */
  readonly factory: Address
  /** The implementation new HCAs run. */
  readonly implementation: Address
  /** `HCAOwnerAndSessionValidator`. */
  readonly validator: Address
  /** The `PermissionedAddressSet` of approved upgrade targets. */
  readonly upgradeSet: Address
  /** ERC-4337 EntryPoint 0.7. */
  readonly entryPoint: Address
  readonly intentExecutor: Address
  readonly gasRefundPaymaster: Address
  /** The VerifiableFactory the HCA factory deploys its proxies through (D4): not the deployment's general one. */
  readonly proxyFactory: Deployments.VerifiableFactory
  /** The EIP-712 domain sessions are signed under. */
  readonly sessionDomain: "smart-session" | "hca"
}

/**
 * The HCA contracts on `chainId`, or `HcaUnavailable` when the client's deployment there has none.
 *
 * @internal
 */
export const requireHca = (ens: Ensforge.Ensforge, chainId: number): Result.Result<HcaContracts, HcaError.HcaError> => {
  const v2 = ens.deployment.chainId === chainId ? ens.deployment.v2 : undefined
  const hca = v2?.hca
  if (v2 === undefined || hca === undefined) {
    return Result.fail(new HcaError.HcaError({ reason: new HcaError.HcaUnavailable({ chainId }), chainId }))
  }

  return Result.succeed({
    factory: hca.standaloneFactory,
    implementation: hca.standaloneImplementation,
    validator: hca.ownerAndSessionValidator,
    upgradeSet: hca.upgradeSet,
    entryPoint: hca.entryPoint,
    intentExecutor: hca.intentExecutor,
    gasRefundPaymaster: hca.gasRefundPaymaster,
    proxyFactory: v2.verifiableFactories.hcas,
    sessionDomain: v2.capabilities.hcaSessionDomain
  })
}
