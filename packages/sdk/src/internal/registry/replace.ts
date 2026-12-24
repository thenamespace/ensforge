import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, getAddress, isAddressEqual, zeroAddress } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Registry from "../../Registry.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { subregistryUnchanged } from "../plan/precondition.ts"
import { randomSalt } from "../resolver/deploy.ts"
import { hasCode } from "../reverse/calls.ts"
import { namesOf } from "../role/table.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import { make as makeWrite } from "../write/write.ts"
import { attachCalls, deployUserRegistry, parentLabel, rootRoles } from "./deploy.ts"
import { inspect } from "./inspect.ts"
import { requireAttachable } from "./plans.ts"
import { copyCalls } from "./replaceCopy.ts"
import { readSource } from "./replaceSource.ts"
import { readTarget, type Target } from "./replaceTarget.ts"

const operation = "Registry.replace"

/** @internal */
export const replace = (
  options: Registry.replace.Options
): Write.Write<Registry.replace.Value, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

      const v2 = reader.ens.deployment.v2
      if (v2 === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 registries" }),
          ...reader.context
        })
      }
      const existing = options.registry === undefined
        ? undefined
        : yield* Effect.fromResult(requireAddress(options.registry, "registry", reader.context))
      if (existing !== undefined && options.salt !== undefined) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "salt",
            input: options.salt,
            detail: "a replacement that continues into `registry` deploys nothing"
          }),
          ...reader.context
        })
      }
      // CREATE2 addresses depend on the account that deploys, so it must be known before sending.
      const signer = context.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the new registry's address depends on the account" }),
          ...reader.context
        })
      }
      const sender = (yield* context.sender) ?? signer

      const loaded = yield* load(reader, parts)
      const holder = yield* requireAttachable(reader, loaded, sender)
      const old = loaded.state.subregistry
      if (old === null) {
        return yield* new NameError.NameError({
          reason: new NameError.RegistryNotFound({
            detail: "the name has no subregistry to replace; `Registry.deploy({ attachTo })` creates one"
          }),
          ...reader.context
        })
      }
      // The copy holds the subnames the chain has now: one an earlier write of the same send adds would be left behind.
      if (Arr.some(context.earlier, (plan) => Arr.some(plan.calls, (call) => isAddressEqual(call.to, old)))) {
        return yield* new PlanError.PlanError({
          reason: new PlanError.PlanStale({
            detail: `an earlier write of the same send changes ${old}, which the replacement copies; send it first`
          }),
          ...reader.context,
          contract: old
        })
      }
      const info = yield* inspect(reader, old, undefined)
      if (info.kind !== "user") {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "name",
            input: parts.name,
            detail: `its subregistry ${old} is a ${info.kind} registry; only user registries can be replaced`
          }),
          ...reader.context,
          contract: old
        })
      }
      const { label: homeLabel, warnings: labelWarnings } = yield* parentLabel(reader, parts)

      const source = yield* readSource(reader, v2, old, parts)
      const { subnames } = source

      // The sender registers the subnames and grants their roles with every root role, given back once the copy is
      // done, unless the old registry gave it them too.
      const kept = Arr.reduce(
        Arr.filter(source.rootGrants, (grant) => isAddressEqual(grant.account, sender)),
        BigInt(0),
        (roles, grant) => roles | grant.roleBitmap
      )
      const temporary = rootRoles(false) & ~kept
      const deployment = existing === undefined
        ? deployUserRegistry(v2, {
          deployer: sender,
          owners: [],
          emancipated: false,
          salt: options.salt ?? randomSalt(),
          grants: [
            ...Arr.filter(source.rootGrants, (grant) => !isAddressEqual(grant.account, sender)),
            { account: sender, roleBitmap: kept | temporary }
          ]
        })
        : undefined
      // CREATE2 cannot deploy twice at one address. A random salt never collides; a chosen one may.
      if (deployment !== undefined && options.salt !== undefined && (yield* hasCode(reader, deployment.address))) {
        return yield* new InputError.InputError({
          reason: new InputError.SaltTaken({
            address: deployment.address,
            detail: "pass it as `registry` to continue a replacement that deployed it"
          }),
          ...reader.context,
          contract: deployment.address
        })
      }
      const target: Target = deployment === undefined
        ? yield* readTarget(reader, {
          registry: existing as Address,
          old,
          parent: { registry: holder.parentRegistry, label: homeLabel },
          sender,
          source,
          name: parts.name
        })
        : {
          address: deployment.address,
          parentSet: false,
          senderRoles: kept | temporary,
          held: Arr.map(subnames, () => undefined)
        }
      const replacement = target.address

      const copy = copyCalls({
        registry: replacement,
        parent: homeLabel === undefined || target.parentSet
          ? undefined
          : { registry: holder.parentRegistry, label: homeLabel },
        subnames,
        held: target.held
      })
      // Only a registry an earlier run deployed can lack them: its switch gave them back before the name switched.
      const lacking = rootRoles(false) & ~target.senderRoles
      if (copy.length > 0 && lacking !== BigInt(0)) {
        return yield* new AuthorizationError.AuthorizationError({
          reason: new AuthorizationError.MissingRoles({
            roles: lacking,
            roleNames: namesOf(lacking, "registry"),
            resource: BigInt(0),
            detail: `the copy into ${replacement} needs every root role`
          }),
          ...reader.context,
          account: sender,
          contract: replacement
        })
      }
      const call = (to: Address, data: Plan.Call["data"]): Plan.Call => ({ to, data, value: BigInt(0) })

      // A subname's own registry records its parent for its canonical name: moved when the sender may, else it
      // keeps naming the old registry, which still resolves nothing for it.
      const children = yield* Effect.forEach(
        Arr.filter(subnames, (subname) => !isAddressEqual(subname.subregistry, zeroAddress)),
        (subname) =>
          Effect.all({
            subname: Effect.succeed(subname),
            parent: readContractOrUndefined(reader, {
              address: subname.subregistry,
              abi: Abis.v2.userRegistry,
              functionName: "getParent"
            }).pipe(Effect.orElseSucceed(() => undefined)),
            movable: readContractOrUndefined(reader, {
              address: subname.subregistry,
              abi: Abis.v2.userRegistry,
              functionName: "hasRootRoles",
              args: [Roles.registry.setParent, sender]
            }).pipe(Effect.orElseSucceed(() => undefined))
          }),
        { concurrency: "unbounded" }
      )
      const onOld = Arr.filter(
        children,
        ({ parent, subname }) => parent !== undefined && isAddressEqual(parent[0], old) && parent[1] === subname.label
      )
      const moves = Arr.map(
        Arr.filter(onOld, ({ movable }) => movable === true),
        ({ subname }) =>
          call(
            subname.subregistry,
            encodeFunctionData({
              abi: Abis.v2.userRegistry,
              functionName: "setParent",
              args: [replacement, subname.label]
            })
          )
      )
      const unmoved = Arr.filter(onOld, ({ movable }) => movable !== true)

      const warnings: Array<Plan.Warning> = [...labelWarnings]
      if (unmoved.length > 0) {
        warnings.push({
          code: "SUBREGISTRY_PARENT_UNCHANGED",
          message: `The registries of ${
            Arr.join(Arr.map(unmoved, ({ subname }) => `${subname.label}.${parts.name}`), ", ")
          } still name the old registry as their parent; their holders fix it with \`Registry.attach\`.`
        })
      }

      const revoked = temporary & target.senderRoles
      const switchCalls = [
        ...moves,
        ...(revoked === BigInt(0) ? [] : [
          call(
            replacement,
            encodeFunctionData({ abi: Abis.v2.userRegistry, functionName: "revokeRootRoles", args: [revoked, sender] })
          )
        ]),
        // The name switches last: until then it resolves its subnames through the old registry.
        ...attachCalls({ ...holder, registry: replacement, label: undefined })
      ]
      const known = homeLabel ?? (parts.encodedLabel ? undefined : parts.label)

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps: [
          ...(deployment === undefined
            ? []
            : [{ id: "deploy", description: "Deploy registry", calls: [deployment.call] }]),
          ...(copy.length === 0 ? [] : [{ id: "copy", description: "Copy subnames", calls: copy }]),
          {
            id: "switch",
            description: "Switch subregistry",
            calls: switchCalls,
            ...(known === undefined ? {} : { preconditions: [subregistryUnchanged(holder.parentRegistry, known, old)] })
          }
        ],
        warnings,
        deploys: deployment === undefined ? [] : [{ contract: "registry", address: deployment.address }],
        touches: {
          names: [parts.name, ...Arr.map(subnames, (subname) => `${subname.label}.${parts.name}`)],
          addresses: []
        }
      })
    }),
    // A replacement plan deploys one registry, unless it continues into `registry`.
    value: (plan): Registry.replace.Value => ({
      registry: options.registry === undefined ? plan.deploys[0]?.address as Address : getAddress(options.registry)
    })
  })
