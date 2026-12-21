import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, encodeFunctionData, hexToBigInt, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type { Grant } from "../grants.ts"
import type { Parts } from "../name/parts.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

// Every registry role and admin role but `wasReserved`, which the registry sets itself and nobody may grant.
const allRegistryRoles = Arr.reduce(
  Object.entries(Roles.registry),
  BigInt(0),
  (bitmap, [name, role]) => name === "wasReserved" ? bitmap : bitmap | role
)

/**
 * The root roles of a new UserRegistry's owners. Not emancipated, they create, renew, remove and repoint children and
 * upgrade freely. Emancipated, they hold none of `Roles.registryBitmaps.unemancipated`, so children are safe from them.
 *
 * @internal
 */
export const rootRoles = (emancipated: boolean): bigint =>
  emancipated ? allRegistryRoles & ~Roles.registryBitmaps.unemancipated : allRegistryRoles

/**
 * The `deployProxy` call that deploys a UserRegistry from `deployer` with `salt`, and the address it gets. Each owner
 * gets `rootRoles(emancipated)` at the root, then `grants` apply.
 *
 * @internal
 */
export const deployUserRegistry = (v2: Deployments.V2, options: {
  readonly deployer: Address
  readonly owners: ReadonlyArray<Address>
  readonly emancipated: boolean
  readonly salt: bigint
  readonly grants?: ReadonlyArray<Grant> | undefined
}): { readonly call: Plan.Call; readonly address: Address } => {
  const factory = v2.verifiableFactories.userRegistries
  const roleBitmap = rootRoles(options.emancipated)
  const owners = Arr.dedupeWith(options.owners, (a, b) => isAddressEqual(a, b))

  return {
    call: {
      to: factory.address,
      data: encodeFunctionData({
        abi: Abis.v2.verifiableFactory,
        functionName: "deployProxy",
        args: [
          v2.implementations.userRegistry,
          options.salt,
          encodeFunctionData({
            abi: Abis.v2.userRegistry,
            functionName: "initialize",
            args: [[...owners.map((account) => ({ account, roleBitmap })), ...(options.grants ?? [])]]
          })
        ]
      }),
      value: BigInt(0)
    },
    address: VerifiableProxy.predictAddress({ factory, deployer: options.deployer, salt: options.salt })
  }
}

/**
 * The calls that make `registry` a name's subregistry: `setSubregistry` on the registry holding the name, then
 * `setParent` on `registry`, so its canonical name is known. Detaching (the zero address), or a label nobody knows,
 * only sets the subregistry.
 *
 * @internal
 */
export const attachCalls = (options: {
  readonly parentRegistry: Address
  readonly tokenId: bigint
  readonly registry: Address
  readonly label: string | undefined
}): ReadonlyArray<Plan.Call> => {
  const setSubregistry: Plan.Call = {
    to: options.parentRegistry,
    data: encodeFunctionData({
      abi: Abis.v2.permissionedRegistry,
      functionName: "setSubregistry",
      args: [options.tokenId, options.registry]
    }),
    value: BigInt(0)
  }
  if (options.label === undefined || isAddressEqual(options.registry, zeroAddress)) return [setSubregistry]

  return [setSubregistry, {
    to: options.registry,
    data: encodeFunctionData({
      abi: Abis.v2.userRegistry,
      functionName: "setParent",
      args: [options.parentRegistry, options.label]
    }),
    value: BigInt(0)
  }]
}

/**
 * The label `setParent` records for a name (L14): its own, or for a name known only by its labelhash, the one the
 * ENSv2 LabelStore holds. `undefined`, with `REGISTRY_PARENT_UNSET`, when not even the LabelStore knows it: `setParent`
 * would store the encoded `[…]` form.
 *
 * @internal
 */
export const parentLabel = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts
): Effect.fn.Return<
  { readonly label: string | undefined; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> {
  if (!parts.encodedLabel) return { label: parts.label, warnings: [] }

  const labelStore = reader.ens.deployment.v2?.contracts.labelStore
  const label = labelStore === undefined ? undefined : yield* readContractOrUndefined(reader, {
    address: labelStore,
    abi: Abis.v2.labelStore,
    functionName: "getLabel",
    args: [hexToBigInt(parts.labelhash)]
  })
  if (label !== undefined && label !== "") return { label, warnings: [] }

  return {
    label: undefined,
    warnings: [{
      code: "REGISTRY_PARENT_UNSET",
      message: `The registry is attached without its parent: the label of ${parts.name} is unknown, so the registry `
        + "has no canonical name."
    }]
  }
})

/**
 * Fails with `SubregistryExists` when making `registry` the subregistry of `name`, whose subregistry is `current`,
 * would replace another one (M20). The caller reads `current` when the plan is made: a plan sent later can still replace
 * one set in between, which a precondition on the step catches.
 *
 * @internal
 */
export const requireNoSubregistry = (options: {
  readonly name: string
  readonly current: Address | null
  readonly registry: Address
  readonly replace: boolean | undefined
}, context: EnsforgeError.Context): Result.Result<void, NameError.NameError> => {
  const { current } = options
  if (options.replace === true || current === null || isAddressEqual(current, options.registry)) {
    return Result.void
  }

  return Result.fail(
    new NameError.NameError({
      reason: new NameError.SubregistryExists({ detail: `${options.name} has subregistry ${current}` }),
      ...context,
      contract: current
    })
  )
}
