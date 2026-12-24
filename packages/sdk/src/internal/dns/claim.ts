import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import type * as Dns from "../../Dns.ts"
import * as DnsError from "../../DnsError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"
import { nonZero, requireAddress } from "../address.ts"
import { make as makePlan } from "../plan/plan.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { readWriteTarget } from "../records/write/profiles.ts"
import { readContract } from "../rpc/readContract.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { inspect } from "./get.ts"

const plan = Effect.fnUntraced(function*(
  context: PlanContext,
  options: Dns.claim.Options
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { status, proof, parts, reader, refusal } = yield* inspect(context.ens, options, "Dns.claim")
  const fail = (reason: DnsError.Reason) => new DnsError.DnsError({ reason, ...reader.context })

  if (refusal !== undefined) return yield* refusal
  if (status.action === "unsupported") return yield* fail(new DnsError.TldNotPublic({}))
  if (status.action === "set-txt-record") return yield* fail(new DnsError.DnsRecordMissing({}))
  if (status.action === "proof-invalid") return yield* fail(new DnsError.DnssecProofFailed({}))

  // `inspect` found a DNS owner, or the action would be `set-txt-record`.
  const dnsOwner = status.dnsOwner as Address
  const v1 = reader.ens.deployment.v1!.contracts
  const sender = (yield* context.sender) ?? context.account
  const owns = sender !== undefined && isAddressEqual(sender, dnsOwner)
  // A claim sent again, such as a retry, keeps the resolver its owner gave the name since.
  const current = options.resolver === undefined && owns && status.owner !== null
      && isAddressEqual(status.owner, dnsOwner)
    ? yield* readContract(reader, {
      address: v1.registry,
      abi: Abis.v1.ensRegistry,
      functionName: "resolver",
      args: [parts.node]
    })
    : null
  const resolver = options.resolver === null
    ? undefined
    : options.resolver === undefined
    ? owns ? nonZero(current) ?? v1.publicResolver : undefined
    : yield* Effect.fromResult(requireAddress(options.resolver, "resolver", reader.context))
  const address = options.address === undefined
    ? undefined
    : yield* Effect.fromResult(requireAddress(options.address, "address", reader.context))

  // `proveAndClaimWithResolver` takes only the DNS owner as sender; anyone may send `proveAndClaim`.
  if ((resolver !== undefined || address !== undefined) && !owns) {
    return yield* new AuthorizationError.AuthorizationError({
      reason: new AuthorizationError.NotApproved({
        detail: `only the DNS owner, ${dnsOwner}, may claim ${parts.name} with a resolver or an address; claim it `
          + "without them"
      }),
      ...reader.context,
      ...(sender === undefined ? {} : { account: sender })
    })
  }
  if (address !== undefined && resolver === undefined) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "address",
        input: options.address,
        detail: "an address needs a resolver to hold it"
      }),
      ...reader.context
    })
  }

  const claim: Plan.Call = {
    to: v1.dnsRegistrar,
    data: resolver === undefined
      ? encodeFunctionData({
        abi: Abis.v1.dnsRegistrar,
        functionName: "proveAndClaim",
        args: [parts.dns, proof.rrsets]
      })
      : encodeFunctionData({
        abi: Abis.v1.dnsRegistrar,
        functionName: "proveAndClaimWithResolver",
        // The registrar's own `setAddr` needs the owner's approval on the resolver; the owner sets it next instead.
        args: [parts.dns, proof.rrsets, resolver, zeroAddress]
      }),
    value: BigInt(0)
  }
  // The address goes to the resolver as the new owner, once the claim gives the name to it.
  const record = address === undefined || resolver === undefined ? [] : [
    resolverCall(
      resolver,
      yield* recordCalls(
        parts,
        { addresses: { "60": address } },
        { keying: (yield* readWriteTarget(reader, resolver, parts.node)).keying },
        reader.context
      )
    )
  ]

  return makePlan({
    operation: "Dns.claim",
    chainId: reader.chainId,
    account: context.account,
    steps: [{ id: "claim", description: `Claim ${parts.name} from DNS`, calls: [claim, ...record] }],
    touches: { names: [parts.name], addresses: [] }
  })
})

/** @internal */
export const claim = (options: Dns.claim.Options): Write.Write<void, Dns.claim.ErrorType> =>
  makeWrite({
    options,
    operation: "Dns.claim",
    plan: (context) => plan(context, options) as Effect.Effect<Plan.Plan, Dns.claim.ErrorType>,
    value: () => undefined,
    contractKind: "registrar"
  })
