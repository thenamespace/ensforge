import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { type Address, isAddressEqual, maxUint64 } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import { isSignerHca } from "../hca/account.ts"
import { requireHca } from "../hca/deployment.ts"
import * as V1Calls from "../name/v1Calls.ts"
import { requireWrappableLabels } from "../name/wrappedLabel.ts"
import { authorize } from "../permission/check.ts"
import { parentReach } from "../permission/evaluate.ts"
import type { Reader } from "../rpc/reader.ts"
import * as Fuses from "../wrapper/fuses.ts"
import type { Subject } from "./load.ts"
import { recordsCall, type ResolverChoice } from "./resolverChoice.ts"

/**
 * The steps that create an ENSv1 subname (table 1c, C1 to C3): one `setSubnodeRecord` on the registry or the
 * NameWrapper, then its records. Records on an existing resolver for another owner need the owner's authority there,
 * so the subname is created for the sender, gets its records, and is handed over (L18); its fuses burn after the
 * hand-over, since `cannotTransfer` would block it.
 *
 * @internal
 */
export const v1CreateSteps = Effect.fnUntraced(function*(reader: Reader, { child, parent }: Subject, input: {
  readonly owner: Address
  readonly sender: Address
  readonly signer: Address
  readonly resolver: ResolverChoice
  readonly records: Omit<Records.Changes, "pubkey"> | undefined
  readonly fuses: number
  readonly expiry: bigint | undefined
}): Effect.fn.Return<ReadonlyArray<Plan.Step>, EnsforgeError.EnsforgeError> {
  const contracts = reader.ens.deployment.v1?.contracts
  const v1 = child.data.v1
  if (contracts === undefined || v1 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv1 subnames" }),
      ...reader.context
    })
  }

  const unsupported = (option: string, detail: string) =>
    new NameError.NameError({
      reason: new NameError.UnsupportedProtocol({ operation: option, detail }),
      ...reader.context
    })
  const wrapped = parent.state.wrapped
  const parentFuses = parent.data.v1?.wrapper.fuses ?? 0
  if (!wrapped && input.fuses !== 0) {
    return yield* unsupported("fuses", "fuses need a parent the NameWrapper holds")
  }
  if (wrapped) {
    yield* Effect.fromResult(requireWrappableLabels(child.data.parts.name, [child.data.parts.label], reader.context))
  }
  if (!wrapped && input.expiry !== undefined) {
    return yield* unsupported("expiry", "a subname of an unwrapped ENSv1 name has no expiry")
  }
  yield* Effect.fromResult(Fuses.burnableMask(Fuses.decode(input.fuses), 0, "parent", reader.context))
  if (
    (Fuses.has(input.fuses, "parentCannotControl") || Fuses.has(input.fuses, "canExtendExpiry"))
    && !Fuses.has(parentFuses, "cannotUnwrap")
  ) {
    return yield* new NameError.NameError({
      reason: new NameError.NameNotLocked({
        detail: "burning parentCannotControl or canExtendExpiry on a subname needs its parent's cannotUnwrap burned"
      }),
      ...reader.context
    })
  }

  yield* authorize(reader, parent, input.sender, ["manageSubnames"])
  // An emancipated subname stays out of its parent's reach until its old expiry, also once its holder unwrapped it
  // (it then looks available); an expired one only while the parent keeps cannotCreateSubdomain unburned.
  const reach = wrapped ? parentReach(v1, parentFuses, child.data.now) : Option.none()
  if (Option.isSome(reach)) {
    return yield* new AuthorizationError.AuthorizationError({
      reason: reach.value,
      ...reader.context,
      contract: contracts.nameWrapper
    })
  }

  const { owner, sender, resolver } = input
  const handOver = resolver.records && input.records !== undefined && !isAddressEqual(owner, sender)
  const hca = Result.getOrUndefined(requireHca(reader.ens, reader.chainId))
  if (wrapped && handOver && hca !== undefined && isSignerHca(hca, input.signer, sender)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "records",
        detail: "an HCA takes no NameWrapper tokens, so it cannot hold the subname to write its records on an existing "
          + "resolver: create it without `records` and set them after, or leave `resolver` out"
      }),
      ...reader.context
    })
  }
  // A subname created without an expiry has already expired. The NameWrapper caps it at its parent's as the call runs,
  // which a renewal sent before it in the same send extends.
  const expiry = input.expiry ?? maxUint64
  const subnode = {
    parentNode: parent.data.parts.node,
    label: child.data.parts.label,
    labelhash: child.data.parts.labelhash
  }
  const holder = handOver ? sender : owner
  const create = wrapped
    ? V1Calls.wrapperSetSubnodeRecord(contracts.nameWrapper, subnode, {
      owner: holder,
      resolver: resolver.address,
      ttl: BigInt(0),
      fuses: handOver ? 0 : input.fuses,
      expiry
    })
    : V1Calls.registrySetSubnodeRecord(contracts.registry, subnode, {
      owner: holder,
      resolver: resolver.address,
      ttl: BigInt(0)
    })
  const handover = !wrapped
    ? [V1Calls.registrySetSubnodeOwner(contracts.registry, subnode, owner)]
    : [
      V1Calls.wrapperSetSubnodeOwner(contracts.nameWrapper, subnode, { owner, fuses: 0, expiry }),
      ...(input.fuses === 0 ? [] : [V1Calls.setChildFuses(contracts.nameWrapper, subnode, input.fuses, expiry)])
    ]

  return [
    {
      id: "create",
      description: "Create subname",
      calls: [...(resolver.deploy === undefined ? [] : [resolver.deploy]), create]
    },
    ...(resolver.records && input.records !== undefined
      ? [{
        id: "records",
        description: "Set records",
        calls: [yield* recordsCall(reader, resolver.address, child.data.parts, input.records)]
      }]
      : []),
    ...(handOver ? [{ id: "handover", description: "Hand over subname", calls: handover }] : [])
  ]
})
