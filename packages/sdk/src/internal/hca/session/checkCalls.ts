import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import {
  type Abi,
  decodeFunctionData,
  type DecodeFunctionDataReturnType,
  encodeFunctionData,
  type Hex,
  isAddressEqual,
  zeroAddress
} from "viem"

import type * as Ensforge from "../../../Ensforge.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaSession from "../../../HcaSession.ts"
import type * as Plan from "../../../Plan.ts"

const decode = <const A extends Abi>(abi: A, data: Hex): Option.Option<DecodeFunctionDataReturnType<A>> =>
  Result.getSuccess(Result.try(() => decodeFunctionData({ abi, data })))

// Record calls a session may make on its resolver: HCAResolverPolicyLib allows these setters, and `multicall` only
// when every inner call is allowed too.
const recordSetters: ReadonlySet<string> = new Set([
  "setAddress",
  "setText",
  "setContenthash",
  "setABI",
  "setInterface",
  "setData",
  "linkToNode",
  "linkToRecord",
  "setName"
])

const isRecordCall = (data: Hex): boolean =>
  Option.match(decode(Abis.v2.permissionedResolver, data), {
    onNone: () => false,
    onSome: (decoded) =>
      decoded.functionName === "multicall"
        ? decoded.args[0].every(isRecordCall)
        : recordSetters.has(decoded.functionName)
  })

// HCAResolverPolicyLib.checkDeployment: the approved PermissionedResolver, every role to the HCA then the owner, only
// record writes at creation, encoded exactly as `initialize` encodes them, at the session's resolver address.
const isSessionResolverDeploy = (v2: Deployments.V2, session: HcaSession.Session, call: Plan.Call): boolean => {
  const deploy = decode(Abis.v2.verifiableFactory, call.data)
  if (Option.isNone(deploy) || deploy.value.functionName !== "deployProxy") return false

  const [implementation, salt, data] = deploy.value.args
  const initialize = decode(Abis.v2.permissionedResolver, data)
  if (Option.isNone(initialize) || initialize.value.functionName !== "initialize") return false

  const [grants, records] = initialize.value.args
  const canonical = encodeFunctionData({
    abi: Abis.v2.verifiableFactory,
    functionName: "deployProxy",
    args: [
      implementation,
      salt,
      encodeFunctionData({ abi: Abis.v2.permissionedResolver, functionName: "initialize", args: [grants, records] })
    ]
  })
  // The validator predicts with its own factory's proxy logic, which is one of the deployment's factories.
  const factory = [v2.verifiableFactories.resolvers, v2.verifiableFactories.userRegistries, v2.verifiableFactories.hcas]
    .find((known) => isAddressEqual(known.address, call.to))

  return isAddressEqual(implementation, v2.implementations.permissionedResolver) &&
    grants.length === 2 &&
    Arr.every(
      Arr.zip(grants, [session.hca, session.owner]),
      ([grant, account]) =>
        isAddressEqual(grant.account, account) && grant.roleBitmap === Roles.enhancedAccessControl.allRoles
    ) &&
    records.every(isRecordCall) &&
    canonical.toLowerCase() === call.data.toLowerCase() &&
    factory !== undefined &&
    isAddressEqual(VerifiableProxy.predictAddress({ factory, deployer: session.hca, salt }), session.terms.resolver)
}

// Whether `calls[index]` is a permit of the refund token from the owner to the HCA, followed by a `transferFrom` of
// the same amount, next to an action: the one pull the validator allows per execution.
const isFundingPair = (session: HcaSession.Session, calls: ReadonlyArray<Plan.Call>, index: number): boolean => {
  const call = calls[index]
  const next = calls[index + 1]
  if (call === undefined || next === undefined || calls.length < 3) return false

  const permit = decode(Abis.shared.erc2612, call.data)
  const pull = decode(Abis.shared.erc20, next.data)
  if (Option.isNone(permit) || permit.value.functionName !== "permit") return false
  if (Option.isNone(pull) || pull.value.functionName !== "transferFrom") return false

  const [owner, spender, value] = permit.value.args
  const [from, to, amount] = pull.value.args

  return isAddressEqual(call.to, session.terms.refundToken) &&
    isAddressEqual(next.to, call.to) &&
    next.value === BigInt(0) &&
    isAddressEqual(owner, session.owner) &&
    isAddressEqual(spender, session.hca) &&
    isAddressEqual(from, session.owner) &&
    isAddressEqual(to, session.hca) &&
    amount === value
}

// Why the session policy refuses `call`, or `undefined` when it allows it. The funding pair is checked by the caller.
const refusal = (v2: Deployments.V2, session: HcaSession.Session, call: Plan.Call): string | undefined => {
  const { resolver } = session.terms
  if (call.value !== BigInt(0)) return "sessions send no value"

  if (isAddressEqual(call.to, v2.contracts.ethRegistrar)) {
    const decoded = Option.getOrUndefined(decode(Abis.v2.ethRegistrar, call.data))
    if (decoded?.functionName === "commit") return undefined
    if (decoded?.functionName !== "register") return "only commit and register are allowed on the registrar"

    const [, owner, , subregistry, registered] = decoded.args
    if (!isAddressEqual(owner, session.owner)) return "names must be registered to the HCA's owner"
    if (!isAddressEqual(subregistry, zeroAddress)) return "the subregistry must be empty"
    if (!isAddressEqual(registered, resolver)) return "the resolver must be the session's"

    return undefined
  }

  if (isAddressEqual(call.to, resolver)) {
    return isRecordCall(call.data) ? undefined : "only record setters on the session's resolver"
  }

  if (isAddressEqual(call.to, v2.verifiableFactories.hcaOwnerAndSessionValidator)) {
    return isSessionResolverDeploy(v2, session, call)
      ? undefined
      : "only the session's resolver may be deployed, with every role for the HCA and its owner and records only"
  }

  if (isAddressEqual(call.to, v2.contracts.defaultReverseRegistrarAdapter)) {
    const decoded = Option.getOrUndefined(decode(Abis.v2.defaultReverseRegistrarAdapter, call.data))

    return decoded?.functionName === "setNameWithHCA" && isAddressEqual(decoded.args[0], session.owner)
      ? undefined
      : "primary names are for the HCA's owner only"
  }

  if (isAddressEqual(call.to, v2.contracts.reverseRegistrarAdapter)) {
    const decoded = Option.getOrUndefined(decode(Abis.v2.reverseRegistrarAdapter, call.data))
    const allowed = decoded?.functionName === "claimWithHCA" &&
      isAddressEqual(decoded.args[0], session.owner) &&
      (isAddressEqual(decoded.args[1], resolver) || isAddressEqual(decoded.args[1], zeroAddress))

    return allowed ? undefined : "reverse claims are for the owner and the session's resolver"
  }

  const token = Option.getOrUndefined(decode(Abis.shared.erc20, call.data))
  if (token?.functionName === "transferFrom") return "a pull needs its permit right before it, in the same execution"
  if (token?.functionName === "approve") {
    return isAddressEqual(token.args[0], v2.contracts.ethRegistrar)
      ? undefined
      : "payment approvals go to the registrar only"
  }
  if (Option.isSome(decode(Abis.shared.erc2612, call.data))) {
    return "a session pulls only its refund token from the owner, once, as a permit and a transferFrom of the same amount next to an action"
  }

  return "not part of the session policy"
}

/**
 * Checks calls against the HCA validator's session policy before anything is signed, as `HCAOwnerAndSessionValidator`
 * would: registrations to the owner with the session's resolver, that resolver's deployment and records, primary
 * names for the owner, payment approvals to the registrar, and one permit pull of the refund token from the owner
 * (H4). Value must be zero.
 *
 * @internal
 */
export const checkSessionCalls = (
  ens: Ensforge.Ensforge,
  session: HcaSession.Session,
  calls: ReadonlyArray<Plan.Call>
): Result.Result<void, HcaError.HcaError> => {
  const context = { operation: "HcaSession.checkCalls", chainId: ens.chain.id, account: session.hca }
  const v2 = ens.deployment.v2
  if (v2 === undefined) {
    return Result.fail(
      new HcaError.HcaError({ reason: new HcaError.HcaUnavailable({ chainId: ens.chain.id }), ...context })
    )
  }

  let pulled = false
  for (let index = 0; index < calls.length; index++) {
    const call = calls[index] as Plan.Call
    const pair = !pulled && isFundingPair(session, calls, index)
    const reason = pair ? undefined : refusal(v2, session, call)
    if (reason !== undefined) {
      return Result.fail(
        new HcaError.HcaError({
          reason: new HcaError.HcaActionNotAllowed({ call, detail: `${call.to} ${call.data.slice(0, 10)}: ${reason}` }),
          ...context,
          contract: call.to,
          functionName: call.data.slice(0, 10)
        })
      )
    }

    if (pair) {
      pulled = true
      index++
    }
  }

  return Result.void
}
