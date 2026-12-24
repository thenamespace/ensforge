import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import { type Address, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import { nonZero } from "../address.ts"
import { authorize } from "../permission/check.ts"
import { subregistryUnchanged } from "../plan/precondition.ts"
import { attachCalls, deployUserRegistry, parentLabel } from "../registry/deploy.ts"
import { plannedRootGrants, plannedSubregistry } from "../registry/planned.ts"
import { randomSalt } from "../resolver/deploy.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Subject } from "./load.ts"
import { recordsCall, type ResolverChoice } from "./resolverChoice.ts"
import * as V2Calls from "./v2Calls.ts"

/**
 * What creating an ENSv2 subname plans: its steps, the contracts they deploy, and their warnings.
 *
 * @internal
 */
export interface V2Create {
  readonly steps: ReadonlyArray<Plan.Step>
  readonly deploys: ReadonlyArray<Plan.Deployment>
  readonly warnings: ReadonlyArray<Plan.Warning>
}

/**
 * The steps that register an ENSv2 subname in its parent's subregistry. A parent without one gets a new UserRegistry
 * first, deployed by the sender for itself and the parent's owner and attached in the step that registers the subname,
 * which fails `PlanStale` if another subregistry is attached in between. A parent an earlier write of the same send
 * gives a subregistry uses that one.
 *
 * @internal
 */
export const v2CreateSteps = Effect.fnUntraced(function*(reader: Reader, { child, parent }: Subject, input: {
  readonly owner: Address
  readonly sender: Address
  readonly resolver: ResolverChoice
  readonly records: Omit<Records.Changes, "pubkey"> | undefined
  readonly roleBitmap: bigint
  readonly expiry: bigint
  readonly emancipate: boolean
  /** The plans sent before this one in the same send: one may give the parent its subregistry. */
  readonly earlier: ReadonlyArray<Plan.Plan>
}): Effect.fn.Return<V2Create, EnsforgeError.EnsforgeError> {
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 subnames" }),
      ...reader.context
    })
  }

  const { sender, resolver } = input
  // A registered ENSv2 name has a registry and a token.
  const parentRegistry = parent.state.registry as Address
  const planned = plannedSubregistry(input.earlier, parentRegistry, parent.state.tokenId as bigint)
  const current = Option.match(planned, { onNone: () => parent.state.subregistry, onSome: nonZero })
  const plannedGrants = current === null
    ? Option.none()
    : plannedRootGrants(input.earlier, v2, { registry: current, deployer: sender })
  const deploys: Array<Plan.Deployment> = []
  const deployCalls: Array<Plan.Call> = resolver.deploy === undefined ? [] : [resolver.deploy]
  let registry: Address
  let attach: ReadonlyArray<Plan.Call> = []
  let preconditions: ReadonlyArray<Plan.Precondition> = []
  let warnings: ReadonlyArray<Plan.Warning> = []

  if (current === null) {
    yield* authorize(reader, parent, sender, ["setSubregistry"])

    const owners = Arr.dedupeWith(
      [sender, ...(parent.state.owner === null ? [] : [parent.state.owner])],
      isAddressEqual
    )
    const deployment = deployUserRegistry(v2, {
      deployer: sender,
      owners,
      emancipated: input.emancipate,
      salt: randomSalt()
    })
    const named = yield* parentLabel(reader, parent.data.parts)
    registry = deployment.address
    deployCalls.unshift(deployment.call)
    deploys.push({ contract: "registry", address: registry })
    attach = attachCalls({ parentRegistry, tokenId: parent.state.tokenId as bigint, registry, label: named.label })
    preconditions = named.label === undefined ? [] : [subregistryUnchanged(parentRegistry, named.label, null)]
    warnings = named.warnings
  } else {
    // Writes sent together may each ask to emancipate the one registry the first of them deploys.
    const emancipated = Option.exists(
      plannedGrants,
      Arr.every((grant) => (grant.roleBitmap & Roles.registryBitmaps.unemancipated) === BigInt(0))
    )
    if (input.emancipate && !emancipated) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidArgument({
          argument: "emancipate",
          detail: "it applies only to the subregistry ensforge deploys for a parent without one"
        }),
        ...reader.context
      })
    }

    registry = current
    const roles = Option.isSome(plannedGrants)
      ? Arr.reduce(
        Arr.filter(plannedGrants.value, (grant) => isAddressEqual(grant.account, sender)),
        BigInt(0),
        (bitmap, grant) => bitmap | grant.roleBitmap
      )
      : yield* readContract(reader, {
        address: registry,
        abi: Abis.v2.permissionedRegistry,
        functionName: "roles",
        args: [BigInt(0), sender],
        contractKind: "registry"
      })
    if ((roles & Roles.registry.registrar) === BigInt(0)) {
      return yield* new AuthorizationError.AuthorizationError({
        reason: new AuthorizationError.MissingRoles({ roles: Roles.registry.registrar, roleNames: ["registrar"] }),
        ...reader.context,
        contract: registry
      })
    }
  }
  if (resolver.deploy !== undefined) deploys.push({ contract: "resolver", address: resolver.address })

  const register = V2Calls.register(registry, {
    label: child.data.parts.label,
    owner: input.owner,
    subregistry: zeroAddress,
    resolver: resolver.address,
    roleBitmap: input.roleBitmap,
    expiry: input.expiry
  })

  return {
    steps: [
      // The attach and register calls need the contracts' code, so the deployments come first.
      ...(deployCalls.length === 0 ? [] : [{ id: "deploy", description: "Deploy contracts", calls: deployCalls }]),
      {
        id: "create",
        description: "Create subname",
        calls: [...attach, register],
        ...(preconditions.length === 0 ? {} : { preconditions })
      },
      ...(resolver.records && input.records !== undefined
        ? [{
          id: "records",
          description: "Set records",
          calls: [yield* recordsCall(reader, resolver.address, child.data.parts, input.records)]
        }]
        : [])
    ],
    deploys,
    warnings
  }
})
